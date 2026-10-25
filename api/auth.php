<?php
/**
 * auth.php
 * Autenticação e validação de login
 * Espaço Guanais - Sistema de Gestão Clínica
 */

require_once 'config.php';

// Iniciar sessão
startSession();

$method = getRequestMethod();
$db = Database::getInstance()->getConnection();

ensureSchemaPacotesStatus($db);

// Bloqueio contra tentativas repetidas de senha:
// - 5 erros seguidos no mesmo usuário bloqueiam ESSE usuário (outros continuam entrando
//   pelo mesmo computador da recepção);
// - 20 erros vindos do mesmo IP (vários usuários) bloqueiam o IP: ataque em massa.
define('LOGIN_MAX_FALHAS', 5);
define('LOGIN_MAX_FALHAS_IP', 20);
define('LOGIN_JANELA_MIN', 15);

function ipCliente() {
    return substr($_SERVER['REMOTE_ADDR'] ?? 'desconhecido', 0, 45);
}

// Minutos restantes de bloqueio para este usuário/IP (0 = liberado)
function minutosBloqueioLogin($db, $usuario) {
    $janela = "criado_em > (NOW() - INTERVAL " . LOGIN_JANELA_MIN . " MINUTE)";
    // Erros do usuário contam só depois do último login certo dele
    $stmt = $db->prepare("SELECT COUNT(*) AS falhas, MAX(criado_em) AS ultima FROM login_tentativas
                          WHERE sucesso = 0 AND usuario = ? AND $janela
                            AND criado_em > COALESCE((SELECT MAX(criado_em) FROM login_tentativas t2
                                                      WHERE t2.sucesso = 1 AND t2.usuario = ?), '1970-01-01')");
    $stmt->execute([$usuario, $usuario]);
    $porUsuario = $stmt->fetch();

    $stmt = $db->prepare("SELECT COUNT(*) AS falhas, MAX(criado_em) AS ultima FROM login_tentativas WHERE sucesso = 0 AND ip = ? AND $janela");
    $stmt->execute([ipCliente()]);
    $porIp = $stmt->fetch();

    $ultima = null;
    if (intval($porUsuario['falhas']) >= LOGIN_MAX_FALHAS) $ultima = $porUsuario['ultima'];
    if (intval($porIp['falhas']) >= LOGIN_MAX_FALHAS_IP) $ultima = max($ultima, $porIp['ultima']);
    if (!$ultima) return 0;
    $liberaEm = strtotime($ultima) + LOGIN_JANELA_MIN * 60;
    return max(1, (int)ceil(($liberaEm - time()) / 60));
}

function registrarTentativaLogin($db, $usuario, $sucesso) {
    $db->prepare("INSERT INTO login_tentativas (usuario, ip, sucesso) VALUES (?, ?, ?)")
       ->execute([substr($usuario, 0, 50), ipCliente(), $sucesso ? 1 : 0]);
    // Limpeza: guarda só os últimos 30 dias
    if (mt_rand(1, 50) === 1) $db->exec("DELETE FROM login_tentativas WHERE criado_em < (NOW() - INTERVAL 30 DAY)");
}

// Senhas padrão de instalação ou fracas demais obrigam a troca no próximo acesso
function senhaPrecisaTroca($usuario, $senha) {
    $fracas = ['0301', 'admin', '1234', '12345', '123456', '12345678', 'senha', 'guanais'];
    return strlen($senha) < 8 || in_array(strtolower($senha), $fracas, true) || strcasecmp($senha, $usuario) === 0;
}

switch ($method) {
    case 'POST':
        // Login
        $input = getJsonInput();
        
        // Se os dados não vierem como JSON, tentar do $_POST
        if (empty($input)) {
            $input = $_POST;
        }
        
        $usuario = isset($input['usuario']) ? trim($input['usuario']) : '';
        $senha = isset($input['senha']) ? $input['senha'] : '';
        
        // Validações
        $errors = [];
        if (empty($usuario)) $errors[] = 'Usuário é obrigatório';
        if (empty($senha)) $errors[] = 'Senha é obrigatória';
        
        if (!empty($errors)) {
            errorResponse('Erro de validação', 400, $errors);
        }
        
        try {
            $bloqueio = minutosBloqueioLogin($db, $usuario);
            if ($bloqueio > 0) {
                errorResponse("Muitas tentativas incorretas. Tente novamente em $bloqueio minuto(s).", 429);
            }

            // Buscar usuário no banco
            $stmt = $db->prepare("SELECT id, usuario, senha, nome, email, tipo FROM usuarios WHERE usuario = ? AND ativo = 1");
            $stmt->execute([$usuario]);
            $user = $stmt->fetch();

            if (!$user) {
                registrarTentativaLogin($db, $usuario, false);
                errorResponse('Usuário ou senha inválidos', 401);
            }
            
            // Validar senha (compatível com hash moderno e legado em texto puro)
            $senhaValida = false;

            // Hash bcrypt/argon etc.
            if (password_verify($senha, $user['senha'])) {
                $senhaValida = true;

                // Se hash precisar rehash, atualiza automaticamente
                if (password_needs_rehash($user['senha'], PASSWORD_BCRYPT)) {
                    $novoHash = password_hash($senha, PASSWORD_BCRYPT);
                    $stmtUpdate = $db->prepare("UPDATE usuarios SET senha = ? WHERE id = ?");
                    $stmtUpdate->execute([$novoHash, $user['id']]);
                }
            }

            // Compatibilidade com senhas antigas armazenadas em texto puro
            if (!$senhaValida && hash_equals((string)$user['senha'], (string)$senha)) {
                $senhaValida = true;

                // Migração transparente para hash seguro
                $novoHash = password_hash($senha, PASSWORD_BCRYPT);
                $stmtUpdate = $db->prepare("UPDATE usuarios SET senha = ? WHERE id = ?");
                $stmtUpdate->execute([$novoHash, $user['id']]);
            }
            
            if (!$senhaValida) {
                registrarTentativaLogin($db, $usuario, false);
                errorResponse('Usuário ou senha inválidos', 401);
            }
            registrarTentativaLogin($db, $usuario, true);

            // Criar sessão (novo ID de sessão a cada login: evita fixação de sessão)
            session_regenerate_id(true);
            $_SESSION['ultimo_acesso'] = time();
            $_SESSION['user_id'] = $user['id'];
            $_SESSION['usuario'] = $user['usuario'];
            $_SESSION['nome'] = $user['nome'];
            $_SESSION['tipo'] = $user['tipo'];
            $_SESSION['logged_in'] = true;
            $_SESSION['trocar_senha'] = senhaPrecisaTroca($user['usuario'], $senha);

            // Buscar permissões
            $stmt = $db->prepare("SELECT modulo, acao, permitido FROM permissoes WHERE usuario_id = ?");
            $stmt->execute([$user['id']]);
            $permissoes = $stmt->fetchAll();
            
            // Gerar token (opcional, para autenticação via API)
            $token = bin2hex(random_bytes(32));
            $_SESSION['api_token'] = $token;
            
            successResponse([
                'success' => true,
                'user' => [
                    'id' => $user['id'],
                    'usuario' => $user['usuario'],
                    'nome' => $user['nome'],
                    'tipo' => $user['tipo'],
                    'permissoes' => $permissoes
                ],
                'trocar_senha' => $_SESSION['trocar_senha'],
                'token' => $token
            ], 'Login realizado com sucesso');
            
        } catch (PDOException $e) {
            errorResponse('Erro ao processar login', 500);
        }
        break;
        
    case 'GET':
        // Verificar se está autenticado
        if (isAuthenticated()) {
            // Buscar permissões
            $stmt = $db->prepare("SELECT modulo, acao, permitido FROM permissoes WHERE usuario_id = ?");
            $stmt->execute([$_SESSION['user_id']]);
            $permissoes = $stmt->fetchAll();

            successResponse([
                'success' => true,
                'user' => [
                    'id' => $_SESSION['user_id'],
                    'usuario' => $_SESSION['usuario'],
                    'nome' => $_SESSION['nome'],
                    'tipo' => $_SESSION['tipo'] ?? 'secretaria',
                    'permissoes' => $permissoes
                ],
                'trocar_senha' => !empty($_SESSION['trocar_senha']),
                'csrf_token' => csrfToken(),
                'logged' => true
            ], 'Usuário autenticado');
        } else {
            successResponse([
                'logged' => false
            ], 'Usuário não autenticado');
        }
        break;
        
    case 'DELETE':
        // Logout
        session_destroy();
        successResponse([], 'Logout realizado com sucesso');
        break;

    case 'PATCH':
        // Validar senha do usuário logado (confirmação sensível)
        if (!isAuthenticated()) {
            errorResponse('Usuário não autenticado', 401);
        }

        $input = getJsonInput();
        if (empty($input)) {
            $input = $_POST;
        }

        $senha = isset($input['senha']) ? (string)$input['senha'] : '';
        if ($senha === '') {
            errorResponse('Senha é obrigatória', 400);
        }

        try {
            $stmt = $db->prepare("SELECT id, senha FROM usuarios WHERE id = ? AND ativo = 1");
            $stmt->execute([$_SESSION['user_id']]);
            $user = $stmt->fetch();

            if (!$user) {
                errorResponse('Usuário não encontrado', 404);
            }

            $senhaValida = false;
            if (password_verify($senha, $user['senha'])) {
                $senhaValida = true;
            } elseif (hash_equals((string)$user['senha'], $senha)) {
                $senhaValida = true;
                $novoHash = password_hash($senha, PASSWORD_BCRYPT);
                $stmtUpdate = $db->prepare("UPDATE usuarios SET senha = ? WHERE id = ?");
                $stmtUpdate->execute([$novoHash, $user['id']]);
            }

            if (!$senhaValida) {
                errorResponse('Senha inválida', 401);
            }

            successResponse(['validado' => true], 'Senha confirmada com sucesso');
        } catch (PDOException $e) {
            errorResponse('Erro ao validar senha', 500);
        }
        break;
        
    case 'PUT':
        // Trocar a própria senha (exige a senha atual)
        if (!isAuthenticated()) {
            errorResponse('Usuário não autenticado', 401);
        }

        $input = getJsonInput();
        $atual = (string)($input['senha_atual'] ?? '');
        $nova = (string)($input['nova_senha'] ?? '');

        if ($atual === '' || $nova === '') {
            errorResponse('Informe a senha atual e a nova senha', 400);
        }
        if (senhaPrecisaTroca($_SESSION['usuario'], $nova)) {
            errorResponse('A nova senha deve ter pelo menos 8 caracteres e não pode ser uma senha comum', 400);
        }
        if ($nova === $atual) {
            errorResponse('A nova senha deve ser diferente da atual', 400);
        }

        try {
            $stmt = $db->prepare("SELECT senha FROM usuarios WHERE id = ? AND ativo = 1");
            $stmt->execute([$_SESSION['user_id']]);
            $hash = $stmt->fetchColumn();
            if (!$hash || !password_verify($atual, $hash)) {
                errorResponse('Senha atual incorreta', 401);
            }

            $stmt = $db->prepare("UPDATE usuarios SET senha = ? WHERE id = ?");
            $stmt->execute([password_hash($nova, PASSWORD_BCRYPT), $_SESSION['user_id']]);
            $_SESSION['trocar_senha'] = false;

            registrarLogAuditoria('usuarios', 'editar', $_SESSION['user_id'], 'Troca de senha');
            successResponse([], 'Senha alterada com sucesso');
        } catch (PDOException $e) {
            errorResponse('Erro ao alterar senha', 500);
        }
        break;

    default:
        errorResponse('Método não permitido', 405);
        break;
}