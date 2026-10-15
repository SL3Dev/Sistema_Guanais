<?php
/**
 * config.php
 * Configuração e conexão com o banco de dados!
 * Espaço Guanais - Sistema de Gestão Clínica
 */

// Configurações de erro (em produção, mantenha display_errors = 0)
error_reporting(E_ALL);
ini_set('display_errors', 0);
ini_set('log_errors', 1);

// Configurações do banco de dados
// Credenciais locais (senha do MySQL) ficam em config.local.php, fora do git.
// Gerado por definir_senha_mysql.ps1 — veja docs/SEGURANCA.md
if (is_file(__DIR__ . '/config.local.php')) {
    require __DIR__ . '/config.local.php';
}
// Fuso horário: o php.ini do XAMPP vem com Europe/Berlin, o que adiantava as datas
// em 5h (vencimento de pacote, nomes de backup, horário do backup automático)
defined('APP_TIMEZONE') || define('APP_TIMEZONE', 'America/Sao_Paulo');
date_default_timezone_set(APP_TIMEZONE);

defined('DB_HOST') || define('DB_HOST', 'localhost');
defined('DB_NAME') || define('DB_NAME', 'espaco_guanais');
defined('DB_USER') || define('DB_USER', 'root');
defined('DB_PASS') || define('DB_PASS', '');
define('DB_CHARSET', 'utf8mb4');

// Configurações da API
define('API_VERSION', '1.0.0');
define('API_NAME', 'Espaço Guanais API');

// Headers CORS
// O frontend é servido same-origin (mesmo host/porta da API), então não é
// preciso liberar origens externas. Só refletimos a Origin quando ela bate
// com o próprio host, evitando que qualquer site externo faça requisições
// autenticadas via cookie de sessão contra a API.
if (isset($_SERVER['HTTP_ORIGIN'])) {
    $originHost = parse_url($_SERVER['HTTP_ORIGIN'], PHP_URL_HOST);
    if ($originHost !== null && $originHost === ($_SERVER['HTTP_HOST'] ?? null)) {
        header('Access-Control-Allow-Origin: ' . $_SERVER['HTTP_ORIGIN']);
        header('Access-Control-Allow-Credentials: true');
    }
}
header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Access-Control-Max-Age: 86400');

// Tratar preflight requests
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

// Headers de conteúdo
header('Content-Type: application/json; charset=utf-8');

/**
 * Classe de conexão com o banco de dados (Singleton)
 */
class Database {
    private static $instance = null;
    private $connection;
    
    private function __construct() {
        try {
            $dsn = "mysql:host=" . DB_HOST . ";dbname=" . DB_NAME . ";charset=" . DB_CHARSET;
            $options = [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
            ];
            $this->connection = new PDO($dsn, DB_USER, DB_PASS, $options);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode([
                'success' => false,
                'error' => 'Erro de conexão com o banco de dados',
                'message' => defined('APP_DEBUG') && APP_DEBUG ? $e->getMessage() : 'Contate o administrador'
            ]);
            exit();
        }
    }
    
    public static function getInstance() {
        if (self::$instance === null) {
            self::$instance = new self();
        }
        return self::$instance;
    }
    
    public function getConnection() {
        return $this->connection;
    }
    
    private function __clone() {}
    public function __wakeup() {
        throw new Exception("Cannot unserialize singleton");
    }
}

/**
 * Funções auxiliares
 */

function jsonResponse($data, $statusCode = 200) {
    http_response_code($statusCode);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    exit();
}

function errorResponse($message, $statusCode = 400, $details = []) {
    $response = [
        'success' => false,
        'error' => $message
    ];
    if (!empty($details)) {
        $response['details'] = $details;
    }
    jsonResponse($response, $statusCode);
}

function successResponse($data, $message = 'Operação realizada com sucesso', $statusCode = 200) {
    jsonResponse([
        'success' => true,
        'message' => $message,
        'data' => $data
    ], $statusCode);
}

function getRequestMethod() {
    return $_SERVER['REQUEST_METHOD'];
}

function getJsonInput() {
    $json = file_get_contents('php://input');
    return json_decode($json, true) ?? [];
}

function validateField($data, $field, $fieldName) {
    if (!isset($data[$field]) || trim($data[$field]) === '') {
        return "O campo $fieldName é obrigatório";
    }
    return null;
}

function sanitize($data) {
    if (is_array($data)) {
        return array_map('sanitize', $data);
    }
    return htmlspecialchars(strip_tags(trim($data)), ENT_QUOTES, 'UTF-8');
}

function formatDateToISO($date) {
    if (empty($date)) return null;
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
        return $date;
    }
    if (preg_match('/^\d{2}\/\d{2}\/\d{4}$/', $date)) {
        list($day, $month, $year) = explode('/', $date);
        return "$year-$month-$day";
    }
    return $date;
}

function formatDateToBR($date) {
    if (empty($date)) return '';
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
        list($year, $month, $day) = explode('-', $date);
        return "$day/$month/$year";
    }
    return $date;
}

function generateId($prefix = '') {
    // uniqid() repete no Windows quando chamado em sequência rápida (ex.: gerar as
    // sessões de um pacote); o sufixo aleatório evita IDs duplicados
    return $prefix . uniqid() . bin2hex(random_bytes(2));
}

function startSession() {
    if (session_status() === PHP_SESSION_NONE) {
        $installationFile = __DIR__ . '/.installation-id';
        if (is_file($installationFile)) {
            session_name('GUANAIS' . substr(hash('sha256', file_get_contents($installationFile)), 0, 24));
        }
        session_start();
    }
}

function isAuthenticated() {
    startSession();
    return isset($_SESSION['user_id']) && $_SESSION['user_id'] > 0;
}

function requireAuth() {
    if (!isAuthenticated()) {
        errorResponse('Usuário não autenticado', 401);
    }
}

function hasPermission($modulo, $acao) {
    startSession();

    if (!isset($_SESSION['user_id']) || $_SESSION['user_id'] <= 0) {
        return false;
    }

    // Admin tem todas as permissões (checado pelo tipo do usuário, não pelo nome)
    if (isset($_SESSION['tipo']) && $_SESSION['tipo'] === 'admin') {
        return true;
    }
    
    $db = Database::getInstance()->getConnection();
    $stmt = $db->prepare("SELECT permitido FROM permissoes WHERE usuario_id = ? AND modulo = ? AND acao = ?");
    $stmt->execute([$_SESSION['user_id'], $modulo, $acao]);
    $result = $stmt->fetch();
    
    return $result && $result['permitido'] == 1;
}

function requirePermission($modulo, $acao) {
    startSession();
    if (!empty($_SESSION['trocar_senha'])) {
        errorResponse('Troque sua senha para continuar usando o sistema', 403);
    }
    if (!hasPermission($modulo, $acao)) {
        errorResponse('Permissão negada', 403);
    }
}

function ensureLogAuditoriaTable($db) {
    $db->exec("CREATE TABLE IF NOT EXISTS log_auditoria (
        id INT PRIMARY KEY AUTO_INCREMENT,
        usuario_id INT NOT NULL,
        usuario_nome VARCHAR(120) NOT NULL,
        modulo VARCHAR(30) NOT NULL,
        acao ENUM('criar','editar','excluir') NOT NULL,
        registro_id VARCHAR(50) NULL,
        registro_descricao VARCHAR(255) NULL,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_log_data (criado_em),
        INDEX idx_log_modulo (modulo),
        INDEX idx_log_usuario (usuario_id),
        INDEX idx_log_acao (acao)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
}

// Garante colunas/valores usados por status do paciente, acompanhamento de
// pacote e status de sessão. Idempotente e barato (só SHOW COLUMNS).
function ensureSchemaPacotesStatus($db) {
    static $verificado = false;
    if ($verificado) return;
    $verificado = true;

    try {
        $stmt = $db->query("SHOW COLUMNS FROM pacientes LIKE 'status'");
        if ($stmt->rowCount() == 0) {
            $db->exec("ALTER TABLE pacientes ADD COLUMN status VARCHAR(30) NOT NULL DEFAULT 'Ativo' AFTER psicologa_responsavel_id");
        }

        $stmt = $db->query("SHOW COLUMNS FROM pacotes LIKE 'total_sessoes'");
        if ($stmt->rowCount() == 0) {
            $db->exec("ALTER TABLE pacotes ADD COLUMN total_sessoes INT NULL AFTER data_fim");
        }

        // Anexos de pacientes (instalações antigas não tinham esta tabela)
        $db->exec("CREATE TABLE IF NOT EXISTS pacientes_arquivos (
            id INT PRIMARY KEY AUTO_INCREMENT,
            paciente_id VARCHAR(20) NOT NULL,
            nome_original VARCHAR(255) NOT NULL,
            nome_arquivo VARCHAR(255) NOT NULL,
            caminho VARCHAR(500) NOT NULL,
            tipo_arquivo VARCHAR(100) NOT NULL,
            tamanho INT NOT NULL,
            criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON UPDATE CASCADE ON DELETE CASCADE,
            INDEX idx_pacientes_arquivos_paciente (paciente_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $stmt = $db->query("SHOW COLUMNS FROM atendimentos LIKE 'hora_atendimento'");
        if ($stmt->rowCount() == 0) {
            $db->exec("ALTER TABLE atendimentos ADD COLUMN hora_atendimento TIME NULL AFTER data_atendimento");
        }
        $stmt = $db->query("SHOW INDEX FROM atendimentos WHERE Key_name = 'idx_atendimentos_paciente_data'");
        if ($stmt->rowCount() == 0) {
            $db->exec("ALTER TABLE atendimentos ADD INDEX idx_atendimentos_paciente_data (paciente_id, data_atendimento)");
        }

        $stmt = $db->query("SHOW COLUMNS FROM atendimentos LIKE 'status'");
        $col = $stmt->fetch();
        if ($col && (strpos($col['Type'], "'Cancelado'") === false || strpos($col['Type'], "'Agendado'") === false)) {
            $db->exec("ALTER TABLE atendimentos MODIFY COLUMN status ENUM('Agendado', 'Confirmado', 'Falta', 'Reagendado', 'Cancelado', 'Exceção Justificada') DEFAULT 'Confirmado'");
        }
    } catch (PDOException $e) {
        // silencioso: endpoints continuam funcionando com a estrutura antiga
    }
}

// Status permitidos
const STATUS_PACIENTE = ['Ativo', 'Em pausa', 'Alta', 'Desistência', 'Inativo'];
const STATUS_ATENDIMENTO = ['Agendado', 'Confirmado', 'Falta', 'Reagendado', 'Cancelado', 'Exceção Justificada'];

// Sessões previstas por tipo de pacote (quando o pacote não define total_sessoes)
function sessoesPadraoPorTipo($tipo) {
    if ($tipo === 'Mensal') return 4;
    if ($tipo === 'Quinzenal') return 2;
    return 1;
}

// Calcula o acompanhamento de um pacote: realizadas, faltas, agendadas, restantes
function calcularAcompanhamentoPacote($db, $pacote) {
    $total = !empty($pacote['total_sessoes']) ? intval($pacote['total_sessoes']) : sessoesPadraoPorTipo($pacote['tipo_pacote']);
    $inicio = formatDateToISO($pacote['data_inicio']);
    $fim = !empty($pacote['data_fim']) ? formatDateToISO($pacote['data_fim']) : null;

    $sql = "SELECT status, COUNT(*) AS total FROM atendimentos WHERE paciente_id = ? AND data_atendimento >= ?";
    $params = [$pacote['paciente_id'], $inicio];
    if ($fim) {
        $sql .= " AND data_atendimento <= ?";
        $params[] = $fim;
    }
    $sql .= " GROUP BY status";

    $contagem = [];
    try {
        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        foreach ($stmt->fetchAll() as $row) {
            $contagem[$row['status']] = intval($row['total']);
        }
    } catch (PDOException $e) {
        // mantém zerado
    }

    // Falta e exceção consomem sessão do pacote; reagendado/cancelado não
    $realizadas = ($contagem['Confirmado'] ?? 0) + ($contagem['Exceção Justificada'] ?? 0);
    $faltas = $contagem['Falta'] ?? 0;
    $consumidas = $realizadas + $faltas;

    return [
        'sessoes_estimadas' => $total,
        'sessoes_realizadas' => $realizadas,
        'sessoes_faltas' => $faltas,
        'sessoes_agendadas' => $contagem['Agendado'] ?? 0,
        'sessoes_canceladas' => $contagem['Cancelado'] ?? 0,
        'sessoes_reagendadas' => $contagem['Reagendado'] ?? 0,
        'sessoes_consumidas' => $consumidas,
        'sessoes_restantes' => max(0, $total - $consumidas),
        'progresso_percentual' => $total > 0 ? min(100, round($consumidas * 100 / $total)) : 0
    ];
}

// ---------- Horário das sessões ----------
// Duração padrão de uma sessão, usada para detectar sobreposição de horários
defined('DURACAO_SESSAO_MIN') || define('DURACAO_SESSAO_MIN', 50);

function normalizarHora($hora) {
    $hora = trim((string)$hora);
    if ($hora === '') return null;
    if (!preg_match('/^([01]\d|2[0-3]):([0-5]\d)(:\d{2})?$/', $hora, $m)) return false;
    return $m[1] . ':' . $m[2];
}

/**
 * Sessões que conflitam com (data, hora) para o mesmo paciente ou para a mesma
 * psicóloga responsável. Sessões canceladas/reagendadas não ocupam horário.
 */
function buscarConflitosHorario($db, $pacienteId, $dataISO, $hora, $ignorarId = null) {
    if (!$hora) return [];
    $stmt = $db->prepare("SELECT psicologa_responsavel_id FROM pacientes WHERE id = ?");
    $stmt->execute([$pacienteId]);
    $psicologaId = $stmt->fetchColumn() ?: null;

    $sql = "SELECT a.id_atendimento, a.paciente_id, a.paciente_nome, a.data_atendimento,
                   TIME_FORMAT(a.hora_atendimento, '%H:%i') AS hora_atendimento, a.status
            FROM atendimentos a
            LEFT JOIN pacientes p ON p.id = a.paciente_id
            WHERE a.data_atendimento = ?
              AND a.hora_atendimento IS NOT NULL
              AND a.status NOT IN ('Cancelado', 'Reagendado')
              AND ABS(TIME_TO_SEC(TIMEDIFF(a.hora_atendimento, ?))) < ?
              AND (a.paciente_id = ?" . ($psicologaId ? " OR p.psicologa_responsavel_id = ?" : "") . ")";
    $params = [$dataISO, $hora . ':00', DURACAO_SESSAO_MIN * 60, $pacienteId];
    if ($psicologaId) $params[] = $psicologaId;
    if ($ignorarId) {
        $sql .= " AND a.id_atendimento <> ?";
        $params[] = $ignorarId;
    }
    $stmt = $db->prepare($sql);
    $stmt->execute($params);
    $conflitos = $stmt->fetchAll();
    foreach ($conflitos as &$c) {
        $c['data_atendimento'] = formatDateToBR($c['data_atendimento']);
        $c['motivo'] = $c['paciente_id'] == $pacienteId ? 'mesmo paciente' : 'mesma psicóloga';
    }
    unset($c);
    return $conflitos;
}

/**
 * Gera as sessões "Agendado" de um pacote.
 * $opts: primeira_data, hora, frequencia ('semanal'|'quinzenal'|'mensal'), quantidade, unidade
 * Retorna ['criadas' => [...], 'conflitos' => [...]] — sessões em conflito também são criadas,
 * mas voltam listadas para a recepção decidir.
 */
function gerarSessoesPacote($db, $pacienteId, $pacote, $opts) {
    $stmt = $db->prepare("SELECT nome FROM pacientes WHERE id = ?");
    $stmt->execute([$pacienteId]);
    $nome = $stmt->fetchColumn();
    if (!$nome) throw new InvalidArgumentException('Paciente não encontrado');

    $hora = normalizarHora($opts['hora'] ?? '');
    if ($hora === false) throw new InvalidArgumentException('Horário inválido');

    $primeira = formatDateToISO($opts['primeira_data'] ?? $pacote['data_inicio']);
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$primeira)) throw new InvalidArgumentException('Data da primeira sessão inválida');
    if ($primeira < formatDateToISO($pacote['data_inicio'])) {
        throw new InvalidArgumentException('A primeira sessão não pode ser antes do início do pacote');
    }

    $passos = ['semanal' => '+1 week', 'quinzenal' => '+2 weeks', 'mensal' => '+1 month'];
    $passo = $passos[$opts['frequencia'] ?? 'semanal'] ?? '+1 week';
    $qtd = max(1, min(52, intval($opts['quantidade'] ?? ($pacote['total_sessoes'] ?? 1))));
    $unidade = in_array($opts['unidade'] ?? '', ['ANIMO', 'ESPAÇO GUANAIS'], true) ? $opts['unidade'] : 'ESPAÇO GUANAIS';
    $tipo = in_array($pacote['tipo_pacote'] ?? '', ['Quinzenal', 'Mensal', 'Avulso'], true) ? $pacote['tipo_pacote'] : 'Avulso';

    $ins = $db->prepare("INSERT INTO atendimentos (
        id_atendimento, paciente_id, paciente_nome, data_atendimento, hora_atendimento,
        tipo_pacote, data_inicio_pacote, status, unidade, observacoes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Agendado', ?, ?)");

    $criadas = [];
    $conflitos = [];
    $data = new DateTime($primeira);
    for ($i = 1; $i <= $qtd; $i++) {
        $dataISO = $data->format('Y-m-d');
        foreach (buscarConflitosHorario($db, $pacienteId, $dataISO, $hora) as $c) {
            $conflitos[] = $c + ['nova_data' => formatDateToBR($dataISO), 'nova_hora' => $hora];
        }
        $id = generateId('A');
        $ins->execute([
            $id, $pacienteId, $nome, $dataISO, $hora ? $hora . ':00' : null,
            $tipo, formatDateToISO($pacote['data_inicio']), $unidade,
            "Sessão $i de $qtd do pacote"
        ]);
        $criadas[] = ['id_atendimento' => $id, 'data' => formatDateToBR($dataISO), 'hora' => $hora];
        $ultimaISO = $dataISO;
        $data->modify($passo);
    }

    // As sessões só contam no acompanhamento se estiverem dentro do período do pacote
    if (!empty($pacote['id'])) {
        $stmt = $db->prepare("UPDATE pacotes SET data_fim = ? WHERE id = ? AND (data_fim IS NULL OR data_fim < ?)");
        $stmt->execute([$ultimaISO, $pacote['id'], $ultimaISO]);
    }
    return ['criadas' => $criadas, 'conflitos' => $conflitos];
}

// Lança a receita de um pacote no financeiro (mesma regra 25% / 75% do financeiro.php).
// Retorna o ID do lançamento, ou null se não houver valor ou o usuário não tiver permissão.
function lancarReceitaPacote($db, $pacienteId, $pacote, $clinica) {
    $valor = floatval($pacote['valor_total'] ?? 0);
    if ($valor <= 0 || !hasPermission('financeiro', 'criar')) return null;

    $stmt = $db->prepare("SELECT nome FROM pacientes WHERE id = ?");
    $stmt->execute([$pacienteId]);
    $nome = $stmt->fetchColumn();
    if (!$nome) return null;

    $clinica = in_array($clinica, ['ANIMO', 'ESPAÇO GUANAIS'], true) ? $clinica : 'ESPAÇO GUANAIS';
    $inicio = formatDateToISO($pacote['data_inicio']);
    $despesa = round($valor * 0.25, 2);
    $id = 'fin_' . time() . '_' . substr(md5(uniqid()), 0, 6);

    $stmt = $db->prepare("INSERT INTO financeiro (
        id, paciente_id, paciente_nome, clinica, tipo_pacote, data_inicio_pacote, data,
        valor, forma_pagamento, nf_emitida, observacoes, despesa_automatica, receita_disponivel
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)");
    $stmt->execute([
        $id, $pacienteId, $nome, $clinica, $pacote['tipo_pacote'], $inicio, $inicio,
        $valor, $pacote['forma_pagamento'] ?? 'Pix', 'Lançamento automático do pacote',
        $despesa, round($valor - $despesa, 2)
    ]);
    return $id;
}

// Registra um evento de auditoria. Nunca lança exceção nem interrompe a
// operação principal — auditoria é observabilidade, não deve derrubar a API.
function registrarLogAuditoria($modulo, $acao, $registroId = null, $descricao = null) {
    try {
        startSession();
        $usuarioId = $_SESSION['user_id'] ?? null;
        if (!$usuarioId) return;

        $db = Database::getInstance()->getConnection();
        ensureLogAuditoriaTable($db);

        $usuarioNome = $_SESSION['nome'] ?? ($_SESSION['usuario'] ?? 'Usuário');

        $stmt = $db->prepare("INSERT INTO log_auditoria (usuario_id, usuario_nome, modulo, acao, registro_id, registro_descricao) VALUES (?, ?, ?, ?, ?, ?)");
        $stmt->execute([$usuarioId, $usuarioNome, $modulo, $acao, $registroId, $descricao]);
    } catch (Exception $e) {
        // silencioso de propósito
    }
}

// Handler global de exceções para garantir JSON sempre
set_exception_handler(function($e) {
    header('Content-Type: application/json');
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'error' => 'Erro interno do servidor',
        'message' => defined('APP_DEBUG') && APP_DEBUG ? $e->getMessage() : 'Contate o administrador'
    ]);
    exit;
});
