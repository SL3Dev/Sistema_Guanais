<?php
/**
 * API de Escalas Clínicas Padronizadas (PHQ-9 e GAD-7)
 * Permite aplicar questionários, calcular scores automaticamente
 * e acompanhar evolução temporal dos pacientes.
 */

require_once 'config.php';
startSession();
requireAuth();

$db = Database::getInstance()->getConnection();
ensureSchemaEscalasClinicas($db);

$method = $_SERVER['REQUEST_METHOD'];

switch ($method) {
    case 'GET':
        // Listar aplicações de escalas por paciente
        requirePermission('prontuario', 'visualizar');

        $pacienteId = $_GET['paciente_id'] ?? null;
        $tipo = $_GET['tipo'] ?? null;

        if (!$pacienteId) {
            errorResponse('Parâmetro paciente_id é obrigatório', 400);
        }

        // Verificar vínculo do psicólogo com o paciente
        if ($_SESSION['tipo'] !== 'admin') {
            $stmt = $db->prepare("SELECT psicologa_responsavel_id FROM pacientes WHERE id = ?");
            $stmt->execute([$pacienteId]);
            $pac = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$pac || (int)$pac['psicologa_responsavel_id'] !== (int)$_SESSION['user_id']) {
                errorResponse('Acesso negado: paciente não vinculado a este profissional', 403);
            }
        }

        $sql = "SELECT e.*, u.nome as aplicado_por_nome
                FROM escalas_clinicas e
                LEFT JOIN usuarios u ON e.aplicado_por = u.id
                WHERE e.paciente_id = ?";
        $params = [$pacienteId];

        if ($tipo) {
            $sql .= " AND e.tipo_escala = ?";
            $params[] = $tipo;
        }

        $sql .= " ORDER BY e.aplicado_em DESC";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $escalas = $stmt->fetchAll(PDO::FETCH_ASSOC);

        successResponse($escalas, 'Escalas listadas');
        break;

    case 'POST':
        // Registrar nova aplicação de escala
        requirePermission('prontuario', 'editar');

        $input = getJsonInput();
        validarCsrf($input);

        $pacienteId = $input['paciente_id'] ?? null;
        $tipoEscala = $input['tipo_escala'] ?? null;
        $respostas = $input['respostas'] ?? null;
        $observacoes = $input['observacoes'] ?? null;

        if (!$pacienteId || !$tipoEscala || !is_array($respostas)) {
            errorResponse('Campos obrigatórios: paciente_id, tipo_escala, respostas (array)', 400);
        }

        // Validar tipo de escala
        if (!in_array($tipoEscala, ['PHQ-9', 'GAD-7'])) {
            errorResponse('Tipo de escala inválido. Use PHQ-9 ou GAD-7.', 400);
        }

        // Validar número de respostas
        $numEsperado = ($tipoEscala === 'PHQ-9') ? 9 : 7;
        if (count($respostas) !== $numEsperado) {
            errorResponse("Escala {$tipoEscala} requer exatamente {$numEsperado} respostas.", 400);
        }

        // Validar valores das respostas (0-3)
        foreach ($respostas as $i => $valor) {
            if (!is_numeric($valor) || $valor < 0 || $valor > 3) {
                errorResponse("Resposta da questão " . ($i + 1) . " deve ser um valor entre 0 e 3.", 400);
            }
        }

        // Verificar vínculo do psicólogo com o paciente
        if ($_SESSION['tipo'] !== 'admin') {
            $stmt = $db->prepare("SELECT psicologa_responsavel_id FROM pacientes WHERE id = ?");
            $stmt->execute([$pacienteId]);
            $pac = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$pac || (int)$pac['psicologa_responsavel_id'] !== (int)$_SESSION['user_id']) {
                errorResponse('Acesso negado: paciente não vinculado a este profissional', 403);
            }
        }

        // Calcular score total
        $scoreTotal = array_sum(array_map('intval', $respostas));

        // Calcular severidade
        $severidade = calcularSeveridade($tipoEscala, $scoreTotal);

        // Inserir no banco
        $stmt = $db->prepare("INSERT INTO escalas_clinicas
            (paciente_id, tipo_escala, respostas, score_total, severidade, aplicado_por, observacoes)
            VALUES (?, ?, ?, ?, ?, ?, ?)");

        $stmt->execute([
            $pacienteId,
            $tipoEscala,
            json_encode(array_map('intval', $respostas)),
            $scoreTotal,
            $severidade,
            $_SESSION['user_id'],
            $observacoes
        ]);

        $id = $db->lastInsertId();

        registrarLogAuditoria('escalas', 'criar', $id, "Aplicação de {$tipoEscala} para paciente {$pacienteId}: score={$scoreTotal}, severidade={$severidade}");

        successResponse([
            'id' => $id,
            'score_total' => $scoreTotal,
            'severidade' => $severidade,
            'interpretacao' => obterInterpretacao($tipoEscala, $severidade)
        ], 'Escala registrada com sucesso');
        break;

    default:
        errorResponse('Método não permitido', 405);
}

/**
 * Calcula a severidade baseada no score e tipo de escala
 */
function calcularSeveridade($tipo, $score) {
    if ($tipo === 'PHQ-9') {
        if ($score <= 4) return 'Mínima';
        if ($score <= 9) return 'Leve';
        if ($score <= 14) return 'Moderada';
        if ($score <= 19) return 'Moderadamente grave';
        return 'Grave';
    } else { // GAD-7
        if ($score <= 4) return 'Mínima';
        if ($score <= 9) return 'Leve';
        if ($score <= 14) return 'Moderada';
        return 'Grave';
    }
}

/**
 * Retorna interpretação clínica da severidade
 */
function obterInterpretacao($tipo, $severidade) {
    $interpretacoes = [
        'PHQ-9' => [
            'Mínima' => 'Sem depressão clinicamente significativa. Monitoramento rotineiro.',
            'Leve' => 'Depressão leve. Considerar acompanhamento e psicoeducação.',
            'Moderada' => 'Depressão moderada. Recomenda-se intervenção terapêutica ativa.',
            'Moderadamente grave' => 'Depressão moderadamente grave. Avaliar necessidade de encaminhamento psiquiátrico.',
            'Grave' => 'Depressão grave. Encaminhamento psiquiátrico urgente recomendado.'
        ],
        'GAD-7' => [
            'Mínima' => 'Ansiedade mínima. Sem indicação de tratamento específico.',
            'Leve' => 'Ansiedade leve. Monitoramento e estratégias de coping.',
            'Moderada' => 'Ansiedade moderada. Intervenção terapêutica recomendada.',
            'Grave' => 'Ansiedade grave. Avaliar medicação ansiolítica e terapia intensiva.'
        ]
    ];

    return $interpretacoes[$tipo][$severidade] ?? '';
}

/**
 * Garante que a tabela de escalas clínicas existe (idempotente)
 */
function ensureSchemaEscalasClinicas($db) {
    $db->exec("CREATE TABLE IF NOT EXISTS escalas_clinicas (
        id INT PRIMARY KEY AUTO_INCREMENT,
        paciente_id VARCHAR(20) NOT NULL,
        tipo_escala ENUM('PHQ-9','GAD-7') NOT NULL,
        respostas JSON NOT NULL COMMENT 'Array de inteiros: pontuação de cada item',
        score_total INT NOT NULL,
        severidade VARCHAR(30) NOT NULL,
        aplicado_por INT NOT NULL,
        aplicado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        observacoes TEXT NULL,
        INDEX idx_escala_paciente (paciente_id),
        INDEX idx_escala_tipo (tipo_escala),
        INDEX idx_escala_data (aplicado_em),
        FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE,
        FOREIGN KEY (aplicado_por) REFERENCES usuarios(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
}