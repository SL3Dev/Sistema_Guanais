<?php
/**
 * pacotes.php
 * CRUD de pacotes de pacientes
 * Espaço Guanais - Sistema de Gestão Clínica
 */

require_once 'config.php';

startSession();
requireAuth();

$method = getRequestMethod();
$db = Database::getInstance()->getConnection();
ensureSchemaPacotesStatus($db);

switch ($method) {
    case 'GET':
        requirePermission('pacientes', 'visualizar');

        // Dados para o recibo do pacote (pagamentos recebidos)
        if (isset($_GET['recibo'])) {
            $stmt = $db->prepare("SELECT pa.*, p.nome AS paciente_nome, p.cpf AS paciente_cpf, p.responsavel_nome
                                  FROM pacotes pa JOIN pacientes p ON p.id = pa.paciente_id WHERE pa.id = ?");
            $stmt->execute([$_GET['recibo']]);
            $pacote = $stmt->fetch();
            if (!$pacote) errorResponse('Pacote não encontrado', 404);

            $stmt = $db->prepare("SELECT id, data, valor, forma_pagamento, clinica FROM financeiro WHERE pacote_id = ? ORDER BY data, criado_em");
            $stmt->execute([$pacote['id']]);
            $pagamentos = $stmt->fetchAll();
            foreach ($pagamentos as &$pg) {
                $pg['valor'] = floatval($pg['valor']);
                $pg['data'] = formatDateToBR($pg['data']);
            }
            unset($pg);

            $cfg = [];
            foreach ($db->query("SELECT chave, valor FROM configuracoes WHERE chave IN ('nome_sistema','recibo_cnpj','recibo_endereco','recibo_responsavel')")->fetchAll() as $c) {
                $cfg[$c['chave']] = $c['valor'];
            }

            $pacote['valor_total'] = floatval($pacote['valor_total']);
            $pacote['data_inicio'] = formatDateToBR($pacote['data_inicio']);
            $pacote['data_fim'] = formatDateToBR($pacote['data_fim']);
            registrarLogAuditoria('pacotes', 'visualizar', $pacote['id'], 'Recibo do pacote — ' . $pacote['paciente_nome']);
            successResponse([
                'pacote' => $pacote,
                'pagamentos' => $pagamentos,
                'clinica' => $cfg,
                'emitido_em' => date('d/m/Y H:i')
            ] + resumoPagamentoPacote($db, $pacote), 'Recibo');
        }

        // Listar pacotes por paciente ou todos
        try {
            $pacienteId = isset($_GET['paciente_id']) ? $_GET['paciente_id'] : null;
            $status = isset($_GET['status']) ? $_GET['status'] : null;
            
            $where = [];
            $params = [];
            
            if ($pacienteId) {
                $where[] = "paciente_id = ?";
                $params[] = $pacienteId;
            }
            if ($status) {
                $where[] = "status = ?";
                $params[] = $status;
            }
            
            $whereClause = !empty($where) ? 'WHERE ' . implode(' AND ', $where) : '';
            
            $sql = "SELECT * FROM pacotes $whereClause ORDER BY data_inicio DESC, criado_em DESC";
            
            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $pacotes = $stmt->fetchAll();
            
            // Calcular status e sessões restantes
            foreach ($pacotes as &$pacote) {
                $pacote['valor_total'] = floatval($pacote['valor_total']);

                // Acompanhamento: realizadas, faltas, agendadas e restantes
                $pacote = array_merge($pacote, calcularAcompanhamentoPacote($db, $pacote), resumoPagamentoPacote($db, $pacote));

                // Definir status detalhado
                if ($pacote['status'] === 'Ativo') {
                    if ($pacote['sessoes_restantes'] === 0) {
                        $pacote['status_detalhado'] = 'Pacote concluído';
                    } else {
                        $pacote['status_detalhado'] = $pacote['sessoes_restantes'] . ' sessões restantes';
                    }
                } else {
                    $pacote['status_detalhado'] = $pacote['status'];
                }
            }
            unset($pacote);

            successResponse($pacotes, 'Pacotes listados');
        } catch (PDOException $e) {
            errorResponse('Erro ao listar pacotes', 500);
        }
        break;
        
    case 'POST':
        $input = getJsonInput();
        if (empty($input)) $input = $_POST;

        // Registrar um pagamento (total ou parcial) do pacote → lançamento no financeiro
        if (($input['acao'] ?? '') === 'pagamento') {
            requirePermission('financeiro', 'criar');
            $stmt = $db->prepare("SELECT * FROM pacotes WHERE id = ?");
            $stmt->execute([$input['pacote_id'] ?? '']);
            $pacote = $stmt->fetch();
            if (!$pacote) errorResponse('Pacote não encontrado', 404);

            $valor = round(floatval($input['valor'] ?? 0), 2);
            $antes = resumoPagamentoPacote($db, $pacote);
            if ($valor <= 0) errorResponse('Informe o valor recebido', 400);
            if ($valor > $antes['saldo_pagamento'] + 0.009) {
                errorResponse('O valor é maior que o saldo do pacote (R$ ' . number_format($antes['saldo_pagamento'], 2, ',', '.') . ')', 400);
            }
            $dataPag = !empty($input['data']) ? formatDateToISO($input['data']) : date('Y-m-d');
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $dataPag)) errorResponse('Data inválida', 400);

            try {
                $finId = lancarReceitaPacote($db, $pacote['paciente_id'], $pacote, $input['unidade'] ?? null, $valor,
                    $input['forma_pagamento'] ?? null, $dataPag, 'Pagamento do pacote ' . $pacote['tipo_pacote']);
            } catch (PDOException $e) {
                errorResponse('Erro ao registrar pagamento', 500);
            }
            registrarLogAuditoria('financeiro', 'criar', $finId, 'Pagamento do pacote ' . $pacote['id'] . ': R$ ' . number_format($valor, 2, ',', '.'));
            successResponse(['financeiro_id' => $finId] + resumoPagamentoPacote($db, $pacote), 'Pagamento registrado');
        }

        requirePermission('pacientes', 'criar');
        // Criar novo pacote
        
        // Validações
        $errors = [];
        if (empty($input['paciente_id'])) $errors[] = validateField($input, 'paciente_id', 'Paciente');
        if (empty($input['tipo_pacote'])) $errors[] = validateField($input, 'tipo_pacote', 'Tipo de pacote');
        if (empty($input['data_inicio'])) $errors[] = validateField($input, 'data_inicio', 'Data de início');
        if (!isset($input['valor_total']) || $input['valor_total'] < 0) $errors[] = 'Valor total inválido';
        
        if (!empty($errors)) {
            errorResponse('Erro de validação', 400, $errors);
        }
        
        try {
            // Gerar ID
            $id = 'pac_' . time() . '_' . bin2hex(random_bytes(2)) /* 19 caracteres: a coluna id é VARCHAR(20) */;
            
            // Calcular data de fim (aproximada)
            $dataInicio = new DateTime(formatDateToISO($input['data_inicio']));
            $dataFim = clone $dataInicio;
            
            if ($input['tipo_pacote'] === 'Mensal') {
                $dataFim->modify('+1 month');
            } elseif ($input['tipo_pacote'] === 'Quinzenal') {
                $dataFim->modify('+15 days');
            }
            
            // Um paciente tem um único pacote ativo: o anterior é encerrado
            $stmt = $db->prepare("UPDATE pacotes SET status = 'Vencido' WHERE paciente_id = ? AND status = 'Ativo'");
            $stmt->execute([sanitize($input['paciente_id'])]);

            $stmt = $db->prepare("INSERT INTO pacotes (
                id, paciente_id, tipo_pacote, data_inicio, data_fim, total_sessoes, valor_total, forma_pagamento, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");

            $result = $stmt->execute([
                $id,
                sanitize($input['paciente_id']),
                $input['tipo_pacote'],
                formatDateToISO($input['data_inicio']),
                !empty($input['data_fim']) ? formatDateToISO($input['data_fim']) : $dataFim->format('Y-m-d'),
                !empty($input['total_sessoes']) ? max(1, intval($input['total_sessoes'])) : sessoesPadraoPorTipo($input['tipo_pacote']),
                floatval($input['valor_total']),
                $input['forma_pagamento'] ?? 'Pix',
                'Ativo'
            ]);
            
            if ($result) {
                // Buscar pacote criado
                $stmt = $db->prepare("SELECT * FROM pacotes WHERE id = ?");
                $stmt->execute([$id]);
                $pacote = $stmt->fetch();
                $pacote['valor_total'] = floatval($pacote['valor_total']);

                // Lançar a receita no financeiro (padrão: sim)
                $pacote['financeiro_id'] = null;
                if (!isset($input['lancar_financeiro']) || $input['lancar_financeiro']) {
                    $pacote['financeiro_id'] = lancarReceitaPacote($db, $pacote['paciente_id'], $pacote, $input['unidade'] ?? null);
                }

                // Agendar as sessões do pacote de uma vez (opcional)
                $pacote['sessoes_geradas'] = null;
                if (!empty($input['agendar']) && is_array($input['agendar']) && hasPermission('atendimentos', 'criar')) {
                    try {
                        $pacote['sessoes_geradas'] = gerarSessoesPacote($db, $pacote['paciente_id'], $pacote, $input['agendar'] + ['unidade' => $input['unidade'] ?? null]);
                        registrarLogAuditoria('atendimentos', 'criar', $id, count($pacote['sessoes_geradas']['criadas']) . ' sessões agendadas do pacote');
                    } catch (InvalidArgumentException $e) {
                        $pacote['sessoes_erro'] = $e->getMessage();
                    } catch (PDOException $e) {
                        $pacote['sessoes_erro'] = 'erro ao gravar as sessões';
                    }
                }

                registrarLogAuditoria('pacotes', 'criar', $id, 'Paciente ' . $pacote['paciente_id'] . ' — ' . $pacote['tipo_pacote']);
                if ($pacote['financeiro_id']) {
                    registrarLogAuditoria('financeiro', 'criar', $pacote['financeiro_id'], 'Receita automática do pacote ' . $id);
                }
                successResponse($pacote, $pacote['financeiro_id'] ? 'Pacote cadastrado e receita lançada no financeiro' : 'Pacote cadastrado com sucesso', 201);
            } else {
                errorResponse('Erro ao cadastrar pacote', 500);
            }
        } catch (PDOException $e) {
            errorResponse('Erro ao cadastrar pacote', 500);
        }
        break;
        
    case 'PUT':
        requirePermission('pacientes', 'editar');
        // Atualizar pacote
        $input = getJsonInput();
        if (empty($input)) $input = $_POST;
        
        if (empty($input['id'])) {
            errorResponse('ID do pacote é obrigatório', 400);
        }
        
        try {
            // Verificar se pacote existe
            $stmt = $db->prepare("SELECT id FROM pacotes WHERE id = ?");
            $stmt->execute([$input['id']]);
            if (!$stmt->fetch()) {
                errorResponse('Pacote não encontrado', 404);
            }
            
            $stmt = $db->prepare("UPDATE pacotes SET 
                tipo_pacote = ?, data_inicio = ?, data_fim = ?, total_sessoes = ?, valor_total = ?, forma_pagamento = ?, status = ?
            WHERE id = ?");

            $result = $stmt->execute([
                $input['tipo_pacote'] ?? 'Avulso',
                isset($input['data_inicio']) ? formatDateToISO($input['data_inicio']) : null,
                isset($input['data_fim']) ? formatDateToISO($input['data_fim']) : null,
                !empty($input['total_sessoes']) ? max(1, intval($input['total_sessoes'])) : null,
                isset($input['valor_total']) ? floatval($input['valor_total']) : 0,
                $input['forma_pagamento'] ?? 'Pix',
                $input['status'] ?? 'Ativo',
                $input['id']
            ]);
            
            if ($result) {
                $stmt = $db->prepare("SELECT * FROM pacotes WHERE id = ?");
                $stmt->execute([$input['id']]);
                $pacote = $stmt->fetch();
                $pacote['valor_total'] = floatval($pacote['valor_total']);

                registrarLogAuditoria('pacotes', 'editar', $input['id'], 'Paciente ' . $pacote['paciente_id'] . ' — ' . $pacote['tipo_pacote']);
                successResponse($pacote, 'Pacote atualizado com sucesso');
            } else {
                errorResponse('Erro ao atualizar pacote', 500);
            }
        } catch (PDOException $e) {
            errorResponse('Erro ao atualizar pacote', 500);
        }
        break;
        
    case 'DELETE':
        requirePermission('pacientes', 'excluir');
        // Excluir pacote
        $id = isset($_GET['id']) ? $_GET['id'] : null;
        
        if (empty($id)) {
            errorResponse('ID do pacote é obrigatório', 400);
        }
        
        try {
            // Verificar se pacote existe
            $stmt = $db->prepare("SELECT id, paciente_id, tipo_pacote FROM pacotes WHERE id = ?");
            $stmt->execute([$id]);
            $pacoteExistente = $stmt->fetch();
            if (!$pacoteExistente) {
                errorResponse('Pacote não encontrado', 404);
            }

            $stmt = $db->prepare("DELETE FROM pacotes WHERE id = ?");
            $result = $stmt->execute([$id]);

            if ($result) {
                registrarLogAuditoria('pacotes', 'excluir', $id, 'Paciente ' . $pacoteExistente['paciente_id'] . ' — ' . $pacoteExistente['tipo_pacote']);
                successResponse([], 'Pacote removido com sucesso');
            } else {
                errorResponse('Erro ao remover pacote', 500);
            }
        } catch (PDOException $e) {
            errorResponse('Erro ao remover pacote', 500);
        }
        break;
        
    default:
        errorResponse('Método não permitido', 405);
        break;
}