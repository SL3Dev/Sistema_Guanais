<?php
/**
 * atendimentos.php
 * CRUD de atendimentos
 * Espaço Guanais - Sistema de Gestão Clínica
 */

require_once 'config.php';

$method = getRequestMethod();
$db = Database::getInstance()->getConnection();
ensureSchemaPacotesStatus($db);

function usuarioEhPsicologa() {
    return isset($_SESSION['tipo']) && $_SESSION['tipo'] === 'psicologa';
}

function psicologaVinculadaAoPaciente($db, $pacienteId) {
    if (!isset($_SESSION['user_id']) || empty($pacienteId)) {
        return false;
    }

    $stmt = $db->prepare("SELECT id FROM pacientes WHERE id = ? AND psicologa_responsavel_id = ? AND ativo = 1");
    $stmt->execute([$pacienteId, $_SESSION['user_id']]);
    return (bool)$stmt->fetch();
}

function bloquearProntuarioSemVinculo($db, $pacienteId) {
    // Admin tem acesso total, como em todo o restante do sistema
    if (isset($_SESSION['tipo']) && $_SESSION['tipo'] === 'admin') {
        return;
    }
    if (!usuarioEhPsicologa() || !psicologaVinculadaAoPaciente($db, $pacienteId)) {
        errorResponse('Acesso ao prontuário negado', 403);
    }
}

/**
 * Aplica a regra de exceção nos atendimentos
 * Se um atendimento Confirmado ultrapassar o limite de dias do pacote,
 * muda o status para "Exceção Justificada"
 */
function aplicarRegraExcecao($db) {
    try {
        $stmt = $db->query("SELECT id_atendimento, status, tipo_pacote, data_atendimento, data_inicio_pacote FROM atendimentos WHERE status = 'Confirmado' AND tipo_pacote != 'Avulso'");
        $atendimentos = $stmt->fetchAll();
        
        $alterados = 0;
        foreach ($atendimentos as $atendimento) {
            $dataAtual = new DateTime($atendimento['data_atendimento']);
            $dataInicio = new DateTime($atendimento['data_inicio_pacote']);
            $diff = $dataAtual->diff($dataInicio)->days;
            
            $limite = $atendimento['tipo_pacote'] === 'Mensal' ? 35 : 20;
            
            if ($diff > $limite) {
                $update = $db->prepare("UPDATE atendimentos SET status = 'Exceção Justificada' WHERE id_atendimento = ?");
                $update->execute([$atendimento['id_atendimento']]);
                $alterados++;
            }
        }
        
        return $alterados;
    } catch (PDOException $e) {
        return 0;
    }
}

switch ($method) {
    case 'GET':
        requirePermission('atendimentos', 'visualizar');
        // Listar atendimentos com filtros opcionais
        try {
            $nome = isset($_GET['nome']) ? trim($_GET['nome']) : '';
            $pacote = isset($_GET['pacote']) ? trim($_GET['pacote']) : '';
            $status = isset($_GET['status']) ? trim($_GET['status']) : '';
            $unidade = isset($_GET['unidade']) ? trim($_GET['unidade']) : '';
            $id = isset($_GET['id']) ? trim($_GET['id']) : '';
            
            $where = [];
            $params = [];
            
            if (!empty($id)) {
                $where[] = "a.id_atendimento = ?";
                $params[] = $id;
            }
            if (!empty($nome)) {
                $where[] = "a.paciente_nome LIKE ?";
                $params[] = "%$nome%";
            }
            if (!empty($pacote)) {
                $where[] = "a.tipo_pacote = ?";
                $params[] = $pacote;
            }
            if (!empty($status)) {
                $where[] = "a.status = ?";
                $params[] = $status;
            }
            if (!empty($unidade)) {
                $where[] = "a.unidade = ?";
                $params[] = $unidade;
            }
            
            // Psicóloga logada: só as sessões dos pacientes dela
            if ($psicologaId = psicologaLogadaId()) {
                $where[] = "p.psicologa_responsavel_id = ?";
                $params[] = $psicologaId;
            }
            if (!empty($_GET['psicologa_id'])) {
                $where[] = "p.psicologa_responsavel_id = ?";
                $params[] = intval($_GET['psicologa_id']);
            }

            $whereClause = !empty($where) ? 'WHERE ' . implode(' AND ', $where) : '';

            $sql = "SELECT a.*, p.cpf, p.telefone as telefone_paciente, p.email as email_paciente, p.psicologa_responsavel_id,
                           u.nome AS psicologa_nome
                    FROM atendimentos a
                    LEFT JOIN pacientes p ON a.paciente_id = p.id
                    LEFT JOIN usuarios u ON u.id = p.psicologa_responsavel_id
                    $whereClause
                    ORDER BY a.data_atendimento DESC, a.hora_atendimento DESC, a.id_atendimento DESC";
            
            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $atendimentos = $stmt->fetchAll();
            
            // Formatar dados e controlar visibilidade da evolução
            $ehAdmin = isset($_SESSION['tipo']) && $_SESSION['tipo'] === 'admin';
            $podeVerEvolucaoGeral = usuarioEhPsicologa();

            foreach ($atendimentos as &$atendimento) {
                $atendimento['data_atendimento'] = formatDateToBR($atendimento['data_atendimento']);
                $atendimento['data_inicio_pacote'] = formatDateToBR($atendimento['data_inicio_pacote']);
                $atendimento['hora_atendimento'] = !empty($atendimento['hora_atendimento']) ? substr($atendimento['hora_atendimento'], 0, 5) : '';

                $podeVerEvolucao = $ehAdmin || ($podeVerEvolucaoGeral
                    && !empty($atendimento['psicologa_responsavel_id'])
                    && intval($atendimento['psicologa_responsavel_id']) === intval($_SESSION['user_id'] ?? 0));

                // Evolução (prontuário) só sai ao abrir UM atendimento, pela psicóloga vinculada ou admin.
                // A listagem geral nunca carrega prontuários (LGPD: dado de saúde, acesso registrado).
                if (!$podeVerEvolucao || empty($id)) {
                    unset($atendimento['evolucao']);
                } elseif (!empty($id)) {
                    registrarLogAuditoria('prontuario', 'visualizar', $atendimento['id_atendimento'],
                        $atendimento['paciente_nome'] . ' — sessão de ' . $atendimento['data_atendimento']);
                }

                $atendimento['psicologa_id'] = $atendimento['psicologa_responsavel_id'] !== null ? intval($atendimento['psicologa_responsavel_id']) : null;
                unset($atendimento['psicologa_responsavel_id']);
            }
            unset($atendimento);
            
            // Calcular resumo
            $totalAtendimentos = count($atendimentos);
            $totalFaltas = 0;
            foreach ($atendimentos as $a) {
                if ($a['status'] === 'Falta') {
                    $totalFaltas++;
                }
            }
            
            $resumo = [
                'total_atendimentos' => $totalAtendimentos,
                'total_faltas' => $totalFaltas
            ];
            
            if (!empty($id) && count($atendimentos) === 1) {
                successResponse([
                    'atendimento' => $atendimentos[0],
                    'resumo' => $resumo
                ], 'Atendimento encontrado');
            } else {
                successResponse([
                    'atendimentos' => $atendimentos,
                    'resumo' => $resumo
                ], 'Atendimentos listados');
            }
        } catch (PDOException $e) {
            errorResponse('Erro ao listar atendimentos', 500);
        }
        break;
        
    case 'POST':
        requirePermission('atendimentos', 'criar');
        // Criar novo atendimento
        $input = getJsonInput();
        validarCsrf($input);
        if (empty($input)) $input = $_POST;
        
        // Validações
        $errors = [];
        if (empty($input['paciente_id'])) $errors[] = validateField($input, 'paciente_id', 'Paciente');
        if (empty($input['paciente_nome'])) $errors[] = validateField($input, 'paciente_nome', 'Nome do paciente');
        if (empty($input['data_atendimento'])) $errors[] = validateField($input, 'data_atendimento', 'Data do atendimento');
        if (empty($input['tipo_pacote'])) $errors[] = validateField($input, 'tipo_pacote', 'Tipo de pacote');
        if (empty($input['data_inicio_pacote'])) $errors[] = validateField($input, 'data_inicio_pacote', 'Data de início do pacote');
        if (empty($input['status'])) $errors[] = validateField($input, 'status', 'Status');
        if (empty($input['unidade'])) $errors[] = validateField($input, 'unidade', 'Unidade');
        
        if (!empty($errors)) {
            errorResponse('Erro de validação', 400, $errors);
        }
        
        try {
            // Usar ID fornecido ou gerar um novo
            $id = !empty($input['id_atendimento']) ? sanitize($input['id_atendimento']) : generateId('A');

            $hora = normalizarHora($input['hora_atendimento'] ?? '');
            if ($hora === false) errorResponse('Horário inválido', 400);

            // Conflito de horário (mesmo paciente ou mesma psicóloga): a tela confirma e reenvia
            if (empty($input['ignorar_conflito'])) {
                $conflitos = buscarConflitosHorario($db, $input['paciente_id'], formatDateToISO($input['data_atendimento']), $hora);
                if ($conflitos) errorResponse('Conflito de horário', 409, $conflitos);
            }

            $stmt = $db->prepare("INSERT INTO atendimentos (
                id_atendimento, paciente_id, paciente_nome, data_atendimento, hora_atendimento,
                tipo_pacote, data_inicio_pacote, status, unidade, observacoes, evolucao
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");

            $result = $stmt->execute([
                $id,
                sanitize($input['paciente_id']),
                sanitize($input['paciente_nome']),
                formatDateToISO($input['data_atendimento']),
                $hora ? $hora . ':00' : null,
                $input['tipo_pacote'],
                formatDateToISO($input['data_inicio_pacote']),
                $input['status'],
                $input['unidade'],
                isset($input['observacoes']) ? sanitize($input['observacoes']) : null,
                isset($input['evolucao']) ? sanitize($input['evolucao']) : null
            ]);
            
            if ($result) {
                // Aplicar regra de exceção
                aplicarRegraExcecao($db);
                
                // Buscar atendimento criado
                $stmt = $db->prepare("SELECT * FROM atendimentos WHERE id_atendimento = ?");
                $stmt->execute([$id]);
                $atendimento = $stmt->fetch();
                $atendimento['data_atendimento'] = formatDateToBR($atendimento['data_atendimento']);
                $atendimento['data_inicio_pacote'] = formatDateToBR($atendimento['data_inicio_pacote']);

                registrarLogAuditoria('atendimentos', 'criar', $id, $atendimento['paciente_nome'] . ' — ' . $atendimento['data_atendimento']);
                successResponse($atendimento, 'Atendimento registrado com sucesso', 201);
            } else {
                errorResponse('Erro ao registrar atendimento', 500);
            }
        } catch (PDOException $e) {
            errorResponse('Erro ao registrar atendimento', 500);
        }
        break;
        
    case 'PUT':
        requirePermission('atendimentos', 'editar');
        // Atualizar atendimento
        $input = getJsonInput();
        validarCsrf($input);
        if (empty($input)) $input = $_POST;
        
        if (empty($input['id_atendimento'])) {
            errorResponse('ID do atendimento é obrigatório', 400);
        }
        
        try {
            if (isset($input['evolucao']) && trim((string)$input['evolucao']) !== '') {
                bloquearProntuarioSemVinculo($db, $input['paciente_id'] ?? '');
            }

            // Verificar se atendimento existe
            $stmt = $db->prepare("SELECT id_atendimento, hora_atendimento FROM atendimentos WHERE id_atendimento = ?");
            $stmt->execute([$input['id_atendimento']]);
            $existente = $stmt->fetch();
            if (!$existente) {
                errorResponse('Atendimento não encontrado', 404);
            }

            // Horário: só muda se enviado (clientes antigos não enviam o campo)
            if (array_key_exists('hora_atendimento', $input)) {
                $hora = normalizarHora($input['hora_atendimento']);
                if ($hora === false) errorResponse('Horário inválido', 400);
                $horaSql = $hora ? $hora . ':00' : null;
            } else {
                $horaSql = $existente['hora_atendimento'];
            }

            $stmt = $db->prepare("UPDATE atendimentos SET
                paciente_id = ?, paciente_nome = ?, data_atendimento = ?, hora_atendimento = ?,
                tipo_pacote = ?, data_inicio_pacote = ?, status = ?, unidade = ?,
                observacoes = ?, evolucao = ?
            WHERE id_atendimento = ?");

            $result = $stmt->execute([
                sanitize($input['paciente_id'] ?? ''),
                sanitize($input['paciente_nome'] ?? ''),
                isset($input['data_atendimento']) ? formatDateToISO($input['data_atendimento']) : null,
                $horaSql,
                $input['tipo_pacote'] ?? 'Avulso',
                isset($input['data_inicio_pacote']) ? formatDateToISO($input['data_inicio_pacote']) : null,
                $input['status'] ?? 'Confirmado',
                $input['unidade'] ?? 'ANIMO',
                isset($input['observacoes']) ? sanitize($input['observacoes']) : null,
                isset($input['evolucao']) ? sanitize($input['evolucao']) : null,
                $input['id_atendimento']
            ]);
            
            if ($result) {
                // Aplicar regra de exceção
                aplicarRegraExcecao($db);
                
                $stmt = $db->prepare("SELECT * FROM atendimentos WHERE id_atendimento = ?");
                $stmt->execute([$input['id_atendimento']]);
                $atendimento = $stmt->fetch();
                $atendimento['data_atendimento'] = formatDateToBR($atendimento['data_atendimento']);
                $atendimento['data_inicio_pacote'] = formatDateToBR($atendimento['data_inicio_pacote']);

                registrarLogAuditoria('atendimentos', 'editar', $input['id_atendimento'], $atendimento['paciente_nome'] . ' — ' . $atendimento['data_atendimento']);
                successResponse($atendimento, 'Atendimento atualizado com sucesso');
            } else {
                errorResponse('Erro ao atualizar atendimento', 500);
            }
        } catch (PDOException $e) {
            errorResponse('Erro ao atualizar atendimento', 500);
        }
        break;
        
    case 'PATCH':
        requirePermission('atendimentos', 'editar');
        // Atualizar apenas evolução ou status
        $input = getJsonInput();
        validarCsrf($input);
        if (empty($input)) $input = $_POST;
        
        if (empty($input['id_atendimento'])) {
            errorResponse('ID do atendimento é obrigatório', 400);
        }
        
        try {
            $stmtAt = $db->prepare("SELECT * FROM atendimentos WHERE id_atendimento = ?");
            $stmtAt->execute([$input['id_atendimento']]);
            $at = $stmtAt->fetch();

            if (!$at) {
                errorResponse('Atendimento não encontrado', 404);
            }

            if (isset($input['status']) && !in_array($input['status'], STATUS_ATENDIMENTO, true)) {
                errorResponse('Status inválido', 400);
            }

            // Reagendar: marca a sessão atual como Reagendado e cria a nova sessão na nova data
            $novaSessaoId = null;
            if (($input['status'] ?? '') === 'Reagendado' && !empty($input['nova_data'])) {
                $novaData = formatDateToISO($input['nova_data']);
                if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $novaData)) {
                    errorResponse('Nova data inválida', 400);
                }
                // Nova hora: a informada, ou a mesma da sessão original
                $novaHora = array_key_exists('nova_hora', $input)
                    ? normalizarHora($input['nova_hora'])
                    : ($at['hora_atendimento'] ? substr($at['hora_atendimento'], 0, 5) : null);
                if ($novaHora === false) errorResponse('Novo horário inválido', 400);

                if (empty($input['ignorar_conflito'])) {
                    $conflitos = buscarConflitosHorario($db, $at['paciente_id'], $novaData, $novaHora, $at['id_atendimento']);
                    if ($conflitos) errorResponse('Conflito de horário', 409, $conflitos);
                }

                $novaSessaoId = generateId('A');
                $obs = 'Reagendado de ' . formatDateToBR($at['data_atendimento']) . ($at['hora_atendimento'] ? ' ' . substr($at['hora_atendimento'], 0, 5) : '');
                if (!empty($input['motivo'])) $obs .= ' — ' . sanitize($input['motivo']);

                $stmtNova = $db->prepare("INSERT INTO atendimentos (
                    id_atendimento, paciente_id, paciente_nome, data_atendimento, hora_atendimento,
                    tipo_pacote, data_inicio_pacote, status, unidade, observacoes
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Agendado', ?, ?)");
                $stmtNova->execute([
                    $novaSessaoId, $at['paciente_id'], $at['paciente_nome'], $novaData, $novaHora ? $novaHora . ':00' : null,
                    $at['tipo_pacote'], $at['data_inicio_pacote'], $at['unidade'], $obs
                ]);
            }

            if (isset($input['evolucao'])) {
                bloquearProntuarioSemVinculo($db, $at['paciente_id']);
            }

            $fields = [];
            $params = [];
            
            if (isset($input['evolucao'])) {
                $fields[] = "evolucao = ?";
                $params[] = sanitize($input['evolucao']);
            }
            
            if (isset($input['status'])) {
                $fields[] = "status = ?";
                $params[] = $input['status'];
            }

            if (!empty($input['motivo']) && in_array($input['status'] ?? '', ['Cancelado', 'Reagendado'], true)) {
                $nota = $input['status'] . ': ' . sanitize($input['motivo']);
                if ($novaSessaoId) $nota .= ' (nova data ' . formatDateToBR(formatDateToISO($input['nova_data'])) . ')';
                $fields[] = "observacoes = TRIM(CONCAT(COALESCE(observacoes, ''), ?))";
                $params[] = "\n" . $nota;
            }
            
            if (empty($fields)) {
                errorResponse('Nenhum campo para atualizar', 400);
            }
            
            $params[] = $input['id_atendimento'];
            $sql = "UPDATE atendimentos SET " . implode(', ', $fields) . " WHERE id_atendimento = ?";
            $stmt = $db->prepare($sql);
            $result = $stmt->execute($params);
            
            if ($result) {
                $desc = $at['paciente_nome'] . (isset($input['status']) ? ' — status: ' . $input['status'] : '');
                registrarLogAuditoria('atendimentos', 'editar', $input['id_atendimento'], $desc);
                if ($novaSessaoId) {
                    registrarLogAuditoria('atendimentos', 'criar', $novaSessaoId, $at['paciente_nome'] . ' — reagendamento');
                }
                successResponse(['id' => $input['id_atendimento'], 'nova_sessao_id' => $novaSessaoId], $novaSessaoId ? 'Sessão reagendada com sucesso' : 'Atendimento atualizado com sucesso');
            } else {
                errorResponse('Erro ao atualizar atendimento', 500);
            }
        } catch (PDOException $e) {
            errorResponse('Erro ao atualizar atendimento', 500);
        }
        break;

    case 'DELETE':
        requirePermission('atendimentos', 'excluir');
        // Excluir atendimento
        $id = isset($_GET['id']) ? $_GET['id'] : null;
        
        if (empty($id)) {
            errorResponse('ID do atendimento é obrigatório', 400);
        }
        
        try {
            // Verificar se atendimento existe
            $stmt = $db->prepare("SELECT id_atendimento, paciente_nome FROM atendimentos WHERE id_atendimento = ?");
            $stmt->execute([$id]);
            $atendimentoExistente = $stmt->fetch();
            if (!$atendimentoExistente) {
                errorResponse('Atendimento não encontrado', 404);
            }

            $stmt = $db->prepare("DELETE FROM atendimentos WHERE id_atendimento = ?");
            $result = $stmt->execute([$id]);

            if ($result) {
                registrarLogAuditoria('atendimentos', 'excluir', $id, $atendimentoExistente['paciente_nome']);
                successResponse([], 'Atendimento removido com sucesso');
            } else {
                errorResponse('Erro ao remover atendimento', 500);
            }
        } catch (PDOException $e) {
            errorResponse('Erro ao remover atendimento', 500);
        }
        break;
        
    default:
        errorResponse('Método não permitido', 405);
        break;
}