<?php
/**
 * pacientes.php
 * CRUD de pacientes
 * Espaço Guanais - Sistema de Gestão Clínica
 */

require_once 'config.php';

function selectPacienteComPsicologa($db, $whereSql, $params = [], $single = false) {
    // Psicóloga logada: só os pacientes vinculados a ela (vale para listagem, busca e detalhe)
    $psicologaId = psicologaLogadaId();
    if ($psicologaId && stripos(ltrim($whereSql), 'WHERE ') === 0) {
        $whereSql = 'WHERE p.psicologa_responsavel_id = ? AND ' . substr(ltrim($whereSql), 6);
        array_unshift($params, $psicologaId);
    }

    $queries = [
        "SELECT p.*, u.nome AS psicologa_nome, u.email AS psicologa_email, u.foto_perfil AS psicologa_foto, u.abordagem AS psicologa_abordagem, u.tipo_psicoterapia AS psicologa_tipo_psicoterapia FROM pacientes p LEFT JOIN usuarios u ON u.id = p.psicologa_responsavel_id $whereSql",
        "SELECT p.*, u.nome AS psicologa_nome, u.email AS psicologa_email, u.foto_perfil AS psicologa_foto FROM pacientes p LEFT JOIN usuarios u ON u.id = p.psicologa_responsavel_id $whereSql",
        "SELECT p.*, u.nome AS psicologa_nome, u.email AS psicologa_email FROM pacientes p LEFT JOIN usuarios u ON u.id = p.psicologa_responsavel_id $whereSql",
        "SELECT p.* FROM pacientes p $whereSql"
    ];

    $lastError = null;
    foreach ($queries as $sql) {
        try {
            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            return $single ? $stmt->fetch() : $stmt->fetchAll();
        } catch (PDOException $e) {
            $lastError = $e;
        }
    }

    if ($lastError) {
        throw $lastError;
    }

    return $single ? null : [];
}

function gerarProximoIdPaciente($db) {
    $stmt = $db->query("SELECT MAX(CAST(id AS UNSIGNED)) AS max_id FROM pacientes WHERE id REGEXP '^[0-9]+$'");
    $row = $stmt->fetch();
    $max = isset($row['max_id']) ? intval($row['max_id']) : 0;
    return strval($max + 1);
}

// Pacote ativo mais recente do paciente, já com o acompanhamento de sessões
function buscarPacoteAtivo($db, $pacienteId) {
    try {
        $stmt = $db->prepare("SELECT * FROM pacotes WHERE paciente_id = ? AND status = 'Ativo' ORDER BY data_inicio DESC, criado_em DESC LIMIT 1");
        $stmt->execute([$pacienteId]);
        $pacote = $stmt->fetch();
    } catch (PDOException $e) {
        return null;
    }
    if (!$pacote) return null;

    $pacote = array_merge($pacote, calcularAcompanhamentoPacote($db, $pacote), resumoPagamentoPacote($db, $pacote));
    $pacote['valor_total'] = floatval($pacote['valor_total']);
    $pacote['data_inicio'] = formatDateToBR($pacote['data_inicio']);
    $pacote['data_fim'] = formatDateToBR($pacote['data_fim']);
    $pacote['vencido'] = !empty($pacote['data_fim']) && formatDateToISO($pacote['data_fim']) < date('Y-m-d');
    return $pacote;
}

// Cria um pacote a partir dos dados enviados junto com o cadastro do paciente
function criarPacoteParaPaciente($db, $pacienteId, $dados) {
    $tipo = in_array($dados['tipo_pacote'] ?? '', ['Quinzenal', 'Mensal', 'Avulso']) ? $dados['tipo_pacote'] : 'Avulso';
    $inicio = formatDateToISO(!empty($dados['data_inicio']) ? $dados['data_inicio'] : date('Y-m-d'));
    $dataFim = new DateTime($inicio);
    if ($tipo === 'Mensal') $dataFim->modify('+1 month');
    elseif ($tipo === 'Quinzenal') $dataFim->modify('+15 days');
    $totalSessoes = !empty($dados['total_sessoes']) ? max(1, intval($dados['total_sessoes'])) : sessoesPadraoPorTipo($tipo);
    $formas = ['Pix', 'Dinheiro', 'Cartão Crédito', 'Cartão Débito'];

    $id = 'pac_' . time() . '_' . bin2hex(random_bytes(2)) /* 19 caracteres: a coluna id é VARCHAR(20) */;
    $stmt = $db->prepare("INSERT INTO pacotes (id, paciente_id, tipo_pacote, data_inicio, data_fim, total_sessoes, valor_total, forma_pagamento, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Ativo')");
    $stmt->execute([
        $id, $pacienteId, $tipo, $inicio, $dataFim->format('Y-m-d'), $totalSessoes,
        floatval($dados['valor_total'] ?? 0),
        in_array($dados['forma_pagamento'] ?? '', $formas) ? $dados['forma_pagamento'] : 'Pix'
    ]);
    // Log de auditoria fica a cargo de quem chama, fora da transação
    // (ensureLogAuditoriaTable faz DDL, que causa commit implícito no MySQL)
    return $id;
}

// Registra (ou retira) o aceite do termo LGPD. Só mexe se o campo vier no envio;
// um aceite já registrado na versão atual mantém a data original.
function aplicarAceiteLgpd($db, $pacienteId, $input) {
    if (!array_key_exists('lgpd_aceite', $input)) return;
    if ($input['lgpd_aceite']) {
        $versao = termoLgpdAtual($db)['versao'];
        $stmt = $db->prepare("UPDATE pacientes SET lgpd_aceite_em = NOW(), lgpd_versao = ?
                              WHERE id = ? AND (lgpd_aceite_em IS NULL OR lgpd_versao IS NULL OR lgpd_versao <> ?)");
        $stmt->execute([$versao, $pacienteId, $versao]);
        if ($stmt->rowCount()) registrarLogAuditoria('pacientes', 'editar', $pacienteId, 'Aceite do termo LGPD v' . $versao);
    } else {
        $stmt = $db->prepare("UPDATE pacientes SET lgpd_aceite_em = NULL, lgpd_versao = NULL WHERE id = ? AND lgpd_aceite_em IS NOT NULL");
        $stmt->execute([$pacienteId]);
        if ($stmt->rowCount()) registrarLogAuditoria('pacientes', 'editar', $pacienteId, 'Consentimento LGPD revogado');
    }
}

function normalizarStatusPaciente($status) {
    return in_array($status, STATUS_PACIENTE, true) ? $status : 'Ativo';
}

$method = getRequestMethod();
$db = Database::getInstance()->getConnection();
ensureSchemaPacotesStatus($db);

switch ($method) {
    case 'GET':
        requirePermission('pacientes', 'visualizar');
        // Listar todos os pacientes ou buscar por ID
        // Texto e versão atuais do termo de consentimento LGPD
        if (isset($_GET['termo_lgpd'])) {
            successResponse(termoLgpdAtual($db), 'Termo LGPD');
        }
        try {
            if (isset($_GET['id'])) {
                // Verificar se é para buscar informações completas (com pacote e atendimentos)
                if (isset($_GET['completo']) && $_GET['completo'] == 'true') {
                    // Buscar paciente específico com dados da psicóloga responsável
                    $paciente = selectPacienteComPsicologa($db, "WHERE p.id = ? AND p.ativo = 1", [$_GET['id']], true);
                    
                    if (!$paciente) {
                        errorResponse('Paciente não encontrado', 404);
                    }
                    
                    // Formatar dados básicos
                    $paciente['data_nascimento'] = formatDateToBR($paciente['data_nascimento']);
                    
                    // Inicializar valores padrão
                    $paciente['pacote'] = null;
                    $paciente['total_atendimentos'] = 0;
                    $paciente['total_faltas'] = 0;
                    
                    // Pacote ativo com acompanhamento de sessões
                    $paciente['pacote'] = buscarPacoteAtivo($db, $_GET['id']);

                    // Sessões recentes (sem evolução clínica) para a visão geral
                    try {
                        $stmt = $db->prepare("SELECT id_atendimento, data_atendimento, TIME_FORMAT(hora_atendimento, '%H:%i') AS hora_atendimento, status, unidade, tipo_pacote FROM atendimentos WHERE paciente_id = ? ORDER BY data_atendimento DESC, hora_atendimento DESC, id_atendimento DESC LIMIT 8");
                        $stmt->execute([$_GET['id']]);
                        $sessoes = $stmt->fetchAll();
                        foreach ($sessoes as &$s) {
                            $s['data_atendimento'] = formatDateToBR($s['data_atendimento']);
                        }
                        unset($s);
                        $paciente['sessoes_recentes'] = $sessoes;
                    } catch (PDOException $e) {
                        $paciente['sessoes_recentes'] = [];
                    }

                    // Contar total de atendimentos (independente do pacote)
                    $stmt = $db->prepare("SELECT COUNT(*) as total FROM atendimentos WHERE paciente_id = ? AND status = 'Confirmado'");
                    $stmt->execute([$_GET['id']]);
                    $atendimentos = $stmt->fetch();
                    $paciente['total_atendimentos'] = intval($atendimentos['total']);
                    
                    // Contar faltas
                    $stmt = $db->prepare("SELECT COUNT(*) as total FROM atendimentos WHERE paciente_id = ? AND status = 'Falta'");
                    $stmt->execute([$_GET['id']]);
                    $faltas = $stmt->fetch();
                    $paciente['total_faltas'] = intval($faltas['total']);
                    
                    // Buscar último atendimento para preenchimento automático
                    $stmt = $db->prepare("SELECT tipo_pacote, data_atendimento, data_inicio_pacote, unidade FROM atendimentos WHERE paciente_id = ? ORDER BY data_atendimento DESC, id_atendimento DESC LIMIT 1");
                    $stmt->execute([$_GET['id']]);
                    $ultimoAtendimento = $stmt->fetch();
                    
                    if ($ultimoAtendimento) {
                        $ultimoAtendimento['data_atendimento'] = formatDateToBR($ultimoAtendimento['data_atendimento']);
                        $ultimoAtendimento['data_inicio_pacote'] = formatDateToBR($ultimoAtendimento['data_inicio_pacote']);
                        $paciente['ultimo_atendimento'] = $ultimoAtendimento;
                    } else {
                        $paciente['ultimo_atendimento'] = null;
                    }
                    
                    successResponse($paciente, 'Paciente encontrado com informações completas');
                } else {
                    // Busca simples (comportamento original)
                    $paciente = selectPacienteComPsicologa($db, "WHERE p.id = ? AND p.ativo = 1", [$_GET['id']], true);
                    
                    if (!$paciente) {
                        errorResponse('Paciente não encontrado', 404);
                    }
                    
                    // Formatar dados
                    $paciente['data_nascimento'] = formatDateToBR($paciente['data_nascimento']);
                    
                    successResponse($paciente, 'Paciente encontrado');
                }
            } else {
                // Listar todos com busca opcional
                $busca = isset($_GET['busca']) ? trim($_GET['busca']) : '';
                
                if (!empty($busca)) {
                    $buscaParam = "%$busca%";
                    $pacientes = selectPacienteComPsicologa($db, "WHERE p.ativo = 1 AND (p.nome LIKE ? OR p.cpf LIKE ? OR p.telefone LIKE ?) ORDER BY p.nome ASC", [$buscaParam, $buscaParam, $buscaParam], false);
                } else {
                    $pacientes = selectPacienteComPsicologa($db, "WHERE p.ativo = 1 ORDER BY p.nome ASC", [], false);
                }
                
                // Formatar dados + resumo do pacote ativo para a listagem
                foreach ($pacientes as &$paciente) {
                    $paciente['data_nascimento'] = formatDateToBR($paciente['data_nascimento']);
                    $paciente['status'] = $paciente['status'] ?? 'Ativo';
                    $pac = buscarPacoteAtivo($db, $paciente['id']);
                    $paciente['pacote_resumo'] = $pac ? [
                        'tipo_pacote' => $pac['tipo_pacote'],
                        'sessoes_consumidas' => $pac['sessoes_consumidas'],
                        'sessoes_estimadas' => $pac['sessoes_estimadas'],
                        'sessoes_restantes' => $pac['sessoes_restantes'],
                        'vencido' => $pac['vencido'],
                        'status_pagamento' => $pac['status_pagamento'],
                        'saldo_pagamento' => $pac['saldo_pagamento']
                    ] : null;
                }
                unset($paciente);

                successResponse($pacientes, 'Pacientes listados');
            }
        } catch (PDOException $e) {
            errorResponse('Erro ao listar pacientes', 500);
        }
        break;
        
    case 'POST':
        requirePermission('pacientes', 'criar');
        // Criar novo paciente
        $input = getJsonInput();
        validarCsrf($input);
        if (empty($input)) $input = $_POST;
        
        // Validações
        $errors = [];
        if (empty($input['nome'])) $errors[] = validateField($input, 'nome', 'Nome');
        if (empty($input['data_nascimento']) && empty($input['data_nasc'])) $errors[] = validateField($input, 'data_nascimento', 'Data de nascimento');
        if (empty($input['telefone'])) $errors[] = validateField($input, 'telefone', 'Telefone');
        
        if (!empty($errors)) {
            errorResponse('Erro de validação', 400, $errors);
        }
        
        try {
            // Sempre gerar ID sequencial numérico (1,2,3...)
            $id = gerarProximoIdPaciente($db);
            
            // Aceitar data_nascimento ou data_nasc (legado)
            $dataNasc = !empty($input['data_nascimento']) ? $input['data_nascimento'] : $input['data_nasc'];
            
            $db->beginTransaction();

            $stmt = $db->prepare("INSERT INTO pacientes (
                id, nome, cpf, data_nascimento, telefone, email, endereco,
                responsavel_nome, responsavel_telefone, emergencia_nome, emergencia_telefone,
                emergencia_parentesco, emergencia_info_adicionais, psicologa_responsavel_id, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");

            $result = $stmt->execute([
                $id,
                sanitize($input['nome']),
                isset($input['cpf']) ? sanitize($input['cpf']) : null,
                formatDateToISO($dataNasc),
                sanitize($input['telefone']),
                isset($input['email']) ? sanitize($input['email']) : null,
                isset($input['endereco']) ? sanitize($input['endereco']) : null,
                isset($input['responsavel_nome']) ? sanitize($input['responsavel_nome']) : null,
                isset($input['responsavel_telefone']) ? sanitize($input['responsavel_telefone']) : null,
                isset($input['emergencia_nome']) ? sanitize($input['emergencia_nome']) : null,
                isset($input['emergencia_telefone']) ? sanitize($input['emergencia_telefone']) : null,
                isset($input['emergencia_parentesco']) ? sanitize($input['emergencia_parentesco']) : null,
                isset($input['emergencia_info_adicionais']) ? sanitize($input['emergencia_info_adicionais']) : null,
                isset($input['psicologa_responsavel_id']) && $input['psicologa_responsavel_id'] !== '' ? intval($input['psicologa_responsavel_id']) : null,
                normalizarStatusPaciente($input['status'] ?? 'Ativo')
            ]);

            // Pacote opcional enviado junto com o cadastro
            if ($result && !empty($input['pacote']) && is_array($input['pacote']) && !empty($input['pacote']['tipo_pacote'])) {
                $pacoteCriadoId = criarPacoteParaPaciente($db, $id, $input['pacote']);
            }

            $db->commit();

            if (!empty($pacoteCriadoId)) {
                registrarLogAuditoria('pacotes', 'criar', $pacoteCriadoId, 'Paciente ' . $id . ' — ' . $input['pacote']['tipo_pacote']);
                $pct = $input['pacote'];
                $pct['id'] = $pacoteCriadoId; // vincula o lançamento financeiro ao pacote
                if (!isset($pct['lancar_financeiro']) || $pct['lancar_financeiro']) {
                    $pct['data_inicio'] = !empty($pct['data_inicio']) ? $pct['data_inicio'] : date('Y-m-d');
                    try {
                        $finId = lancarReceitaPacote($db, $id, $pct, $pct['unidade'] ?? null);
                        if ($finId) registrarLogAuditoria('financeiro', 'criar', $finId, 'Receita automática do pacote ' . $pacoteCriadoId);
                    } catch (PDOException $e) {
                        // paciente e pacote já foram salvos; a receita pode ser lançada manualmente
                    }
                }

                // Agendar as sessões do pacote de uma vez (opcional)
                if (!empty($pct['agendar']) && is_array($pct['agendar']) && hasPermission('atendimentos', 'criar')) {
                    try {
                        $stmt = $db->prepare("SELECT * FROM pacotes WHERE id = ?");
                        $stmt->execute([$pacoteCriadoId]);
                        $sessoesGeradas = gerarSessoesPacote($db, $id, $stmt->fetch(), $pct['agendar'] + ['unidade' => $pct['unidade'] ?? null]);
                        registrarLogAuditoria('atendimentos', 'criar', $pacoteCriadoId, count($sessoesGeradas['criadas']) . ' sessões agendadas do pacote');
                    } catch (InvalidArgumentException $e) {
                        $sessoesErro = $e->getMessage();
                    } catch (PDOException $e) {
                        // paciente e pacote já foram salvos; não devolver erro de "duplicado"
                        $sessoesErro = 'erro ao gravar as sessões';
                    }
                }
            }

            if ($result) {
                aplicarAceiteLgpd($db, $id, $input);
                // Buscar paciente criado
                $paciente = selectPacienteComPsicologa($db, "WHERE p.id = ?", [$id], true);
                $paciente['data_nascimento'] = formatDateToBR($paciente['data_nascimento']);

                $paciente['sessoes_geradas'] = $sessoesGeradas ?? null;
                $paciente['sessoes_erro'] = $sessoesErro ?? null;

                registrarLogAuditoria('pacientes', 'criar', $id, $paciente['nome']);
                successResponse($paciente, 'Paciente cadastrado com sucesso', 201);
            } else {
                errorResponse('Erro ao cadastrar paciente', 500);
            }
        } catch (PDOException $e) {
            if ($db->inTransaction()) $db->rollBack();
            if ($e->getCode() == 23000) {
                // Se já existir, talvez seja um update disfarçado de importação
                errorResponse('Paciente já cadastrado (ID ou CPF duplicado)', 409);
            } else {
                errorResponse('Erro ao cadastrar paciente', 500);
            }
        }
        break;
        
    case 'PUT':
        requirePermission('pacientes', 'editar');
        // Atualizar paciente
        $input = getJsonInput();
        validarCsrf($input);
        if (empty($input)) $input = $_POST;
        
        if (empty($input['id'])) {
            errorResponse('ID do paciente é obrigatório', 400);
        }
        
        // Validações
        $errors = [];
        if (empty($input['nome'])) $errors[] = validateField($input, 'nome', 'Nome');
        if (empty($input['data_nascimento'])) $errors[] = validateField($input, 'data_nascimento', 'Data de nascimento');
        if (empty($input['telefone'])) $errors[] = validateField($input, 'telefone', 'Telefone');
        
        if (!empty($errors)) {
            errorResponse('Erro de validação', 400, $errors);
        }
        
        try {
            // Verificar se paciente existe
            $stmt = $db->prepare("SELECT id FROM pacientes WHERE id = ?");
            $stmt->execute([$input['id']]);
            if (!$stmt->fetch()) {
                errorResponse('Paciente não encontrado', 404);
            }
            
            $stmt = $db->prepare("UPDATE pacientes SET 
                nome = ?, cpf = ?, data_nascimento = ?, telefone = ?, email = ?, endereco = ?,
                responsavel_nome = ?, responsavel_telefone = ?, emergencia_nome = ?, emergencia_telefone = ?,
                emergencia_parentesco = ?, emergencia_info_adicionais = ?, psicologa_responsavel_id = ?,
                status = COALESCE(?, status)
            WHERE id = ?");
            
            $result = $stmt->execute([
                sanitize($input['nome']),
                isset($input['cpf']) ? sanitize($input['cpf']) : null,
                formatDateToISO($input['data_nascimento']),
                sanitize($input['telefone']),
                isset($input['email']) ? sanitize($input['email']) : null,
                isset($input['endereco']) ? sanitize($input['endereco']) : null,
                isset($input['responsavel_nome']) ? sanitize($input['responsavel_nome']) : null,
                isset($input['responsavel_telefone']) ? sanitize($input['responsavel_telefone']) : null,
                isset($input['emergencia_nome']) ? sanitize($input['emergencia_nome']) : null,
                isset($input['emergencia_telefone']) ? sanitize($input['emergencia_telefone']) : null,
                isset($input['emergencia_parentesco']) ? sanitize($input['emergencia_parentesco']) : null,
                isset($input['emergencia_info_adicionais']) ? sanitize($input['emergencia_info_adicionais']) : null,
                isset($input['psicologa_responsavel_id']) && $input['psicologa_responsavel_id'] !== '' ? intval($input['psicologa_responsavel_id']) : null,
                !empty($input['status']) ? normalizarStatusPaciente($input['status']) : null,
                $input['id']
            ]);
            
            if ($result) {
                aplicarAceiteLgpd($db, $input['id'], $input);
                $paciente = selectPacienteComPsicologa($db, "WHERE p.id = ?", [$input['id']], true);
                $paciente['data_nascimento'] = formatDateToBR($paciente['data_nascimento']);

                registrarLogAuditoria('pacientes', 'editar', $input['id'], $paciente['nome']);
                successResponse($paciente, 'Paciente atualizado com sucesso');
            } else {
                errorResponse('Erro ao atualizar paciente', 500);
            }
        } catch (PDOException $e) {
            errorResponse('Erro ao atualizar paciente', 500);
        }
        break;
        
    case 'PATCH':
        requirePermission('pacientes', 'editar');
        // Alterar apenas o status do paciente
        $input = getJsonInput();
        validarCsrf($input);

        if (empty($input['id']) || empty($input['status'])) {
            errorResponse('ID e status do paciente são obrigatórios', 400);
        }
        if (!in_array($input['status'], STATUS_PACIENTE, true)) {
            errorResponse('Status inválido', 400);
        }

        try {
            $stmt = $db->prepare("SELECT id, nome FROM pacientes WHERE id = ? AND ativo = 1");
            $stmt->execute([$input['id']]);
            $pacienteExistente = $stmt->fetch();
            if (!$pacienteExistente) {
                errorResponse('Paciente não encontrado', 404);
            }

            $stmt = $db->prepare("UPDATE pacientes SET status = ? WHERE id = ?");
            $stmt->execute([$input['status'], $input['id']]);

            registrarLogAuditoria('pacientes', 'editar', $input['id'], $pacienteExistente['nome'] . ' — status: ' . $input['status']);
            successResponse(['id' => $input['id'], 'status' => $input['status']], 'Status do paciente atualizado');
        } catch (PDOException $e) {
            errorResponse('Erro ao atualizar status do paciente', 500);
        }
        break;

    case 'DELETE':
        requirePermission('pacientes', 'excluir');
        // Excluir paciente (soft delete)
        $id = isset($_GET['id']) ? $_GET['id'] : (isset($input['id']) ? $input['id'] : null);
        
        if (empty($id)) {
            errorResponse('ID do paciente é obrigatório', 400);
        }
        
        try {
            // Verificar se paciente existe
            $stmt = $db->prepare("SELECT id, nome FROM pacientes WHERE id = ?");
            $stmt->execute([$id]);
            $pacienteExistente = $stmt->fetch();
            if (!$pacienteExistente) {
                errorResponse('Paciente não encontrado', 404);
            }

            // Soft delete
            $stmt = $db->prepare("UPDATE pacientes SET ativo = 0 WHERE id = ?");
            $result = $stmt->execute([$id]);

            if ($result) {
                registrarLogAuditoria('pacientes', 'excluir', $id, $pacienteExistente['nome']);
                successResponse([], 'Paciente removido com sucesso');
            } else {
                errorResponse('Erro ao remover paciente', 500);
            }
        } catch (PDOException $e) {
            errorResponse('Erro ao remover paciente', 500);
        }
        break;
        
    default:
        errorResponse('Método não permitido', 405);
        break;
}