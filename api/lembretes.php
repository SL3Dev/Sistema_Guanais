<?php
/**
 * API de Lembretes WhatsApp (Deep Link)
 * Gera links wa.me com mensagem personalizada para lembretes de consulta.
 * Não envia mensagens diretamente — apenas gera o link clicável.
 */
require_once 'config.php';
startSession();
requireAuth();

$db = Database::getInstance()->getConnection();
ensureSchemaLembretesWhatsApp($db);

$method = $_SERVER['REQUEST_METHOD'];

switch ($method) {
    case 'GET':
        // Listar lembretes pendentes ou por filtro
        requirePermission('agenda', 'visualizar');

        $status = $_GET['status'] ?? 'pendente';
        $dataInicio = $_GET['data_inicio'] ?? date('Y-m-d');
        $dataFim = $_GET['data_fim'] ?? date('Y-m-d');

        $sql = "SELECT l.*, p.nome as paciente_nome, p.telefone as paciente_telefone,
                       u.nome as criado_por_nome
                FROM lembretes_whatsapp l
                LEFT JOIN pacientes p ON l.paciente_id = p.id
                LEFT JOIN usuarios u ON l.criado_por = u.id
                WHERE l.status = ? AND DATE(l.agendado_para) BETWEEN ? AND ?";
        $params = [$status, $dataInicio, $dataFim];

        // Filtrar por psicólogo se não for admin
        if ($_SESSION['tipo'] !== 'admin') {
            $sql .= " AND (l.criado_por = ? OR EXISTS (
                        SELECT 1 FROM pacientes pp
                        WHERE pp.id = l.paciente_id
                        AND pp.psicologa_responsavel_id = ?))";
            $params[] = $_SESSION['user_id'];
            $params[] = $_SESSION['user_id'];
        }

        $sql .= " ORDER BY l.agendado_para ASC";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $lembretes = $stmt->fetchAll(PDO::FETCH_ASSOC);

        successResponse($lembretes, 'Lembretes listados');
        break;

    case 'POST':
        // Criar novo lembrete
        requirePermission('agenda', 'editar');
        $input = getJsonInput();
        validarCsrf($input);

        $pacienteId = $input['paciente_id'] ?? null;
        $atendimentoId = $input['atendimento_id'] ?? null;
        $telefone = $input['telefone'] ?? null;
        $mensagem = $input['mensagem'] ?? null;
        $agendadoPara = $input['agendado_para'] ?? null;

        if (!$pacienteId || !$telefone || !$mensagem || !$agendadoPara) {
            errorResponse('Campos obrigatórios: paciente_id, telefone, mensagem, agendado_para', 400);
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

        // Gerar link WhatsApp
        $link = gerarLinkWhatsApp($telefone, $mensagem);

        // Inserir lembrete
        $stmt = $db->prepare("INSERT INTO lembretes_whatsapp
                              (paciente_id, atendimento_id, telefone, mensagem, agendado_para, status, criado_por)
                              VALUES (?, ?, ?, ?, ?, 'pendente', ?)");
        $stmt->execute([
            $pacienteId,
            $atendimentoId,
            $telefone,
            $mensagem,
            $agendadoPara,
            $_SESSION['user_id']
        ]);

        $id = $db->lastInsertId();

        registrarLogAuditoria('lembretes', 'criar', $id, "Lembrete WhatsApp criado para paciente {$pacienteId}");

        successResponse([
            'id' => $id,
            'link' => $link,
            'mensagem' => $mensagem
        ], 'Lembrete criado com sucesso');
        break;

    case 'PATCH':
        // Atualizar status do lembrete (enviado/confirmado/cancelado)
        requirePermission('agenda', 'editar');
        $input = getJsonInput();
        validarCsrf($input);

        $id = $input['id'] ?? null;
        $novoStatus = $input['status'] ?? null;

        if (!$id || !$novoStatus) {
            errorResponse('Campos obrigatórios: id, status', 400);
        }

        if (!in_array($novoStatus, ['enviado', 'confirmado', 'cancelado'])) {
            errorResponse('Status inválido. Use: enviado, confirmado ou cancelado.', 400);
        }

        // Verificar propriedade do lembrete
        $stmt = $db->prepare("SELECT * FROM lembretes_whatsapp WHERE id = ?");
        $stmt->execute([$id]);
        $lembrete = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$lembrete) {
            errorResponse('Lembrete não encontrado', 404);
        }

        if ($_SESSION['tipo'] !== 'admin' && (int)$lembrete['criado_por'] !== (int)$_SESSION['user_id']) {
            errorResponse('Acesso negado', 403);
        }

        // Atualizar status
        $stmt = $db->prepare("UPDATE lembretes_whatsapp SET status = ? WHERE id = ?");
        $stmt->execute([$novoStatus, $id]);

        registrarLogAuditoria('lembretes', 'editar', $id, "Status alterado para {$novoStatus}");

        successResponse(['id' => $id, 'status' => $novoStatus], 'Status atualizado');
        break;

    default:
        errorResponse('Método não permitido', 405);
}

/**
 * Gera link WhatsApp deep link (wa.me)
 */
function gerarLinkWhatsApp($telefone, $mensagem) {
    // Remove caracteres não numéricos
    $tel = preg_replace('/\D/', '', $telefone);

    // Adiciona DDI Brasil se necessário
    if (strlen($tel) === 11) {
        $tel = '55' . $tel;
    } elseif (strlen($tel) === 10) {
        // Telefone fixo ou celular antigo sem nono dígito
        $tel = '55' . $tel;
    }

    $msg = urlencode($mensagem);
    return "https://wa.me/{$tel}?text={$msg}";
}

/**
 * Garante que a tabela de lembretes existe (idempotente)
 */
function ensureSchemaLembretesWhatsApp($db) {
    $db->exec("CREATE TABLE IF NOT EXISTS lembretes_whatsapp (
        id INT PRIMARY KEY AUTO_INCREMENT,
        paciente_id VARCHAR(20) NOT NULL,
        atendimento_id VARCHAR(20) NULL,
        telefone VARCHAR(20) NOT NULL,
        mensagem TEXT NOT NULL,
        agendado_para DATETIME NOT NULL,
        status ENUM('pendente','enviado','confirmado','cancelado') DEFAULT 'pendente',
        criado_por INT NOT NULL,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_lembrete_agenda (agendado_para, status),
        FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
}