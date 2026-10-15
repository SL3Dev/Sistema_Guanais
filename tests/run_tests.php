<?php
/**
 * tests/run_tests.php
 * Testes automáticos dos fluxos principais pela API (como a tela usa).
 *
 * Seguro para rodar a qualquer momento: cria um banco DESCARTÁVEL
 * (espaco_guanais_teste_xxxx), sobe um servidor PHP embutido apontando para ele,
 * roda os testes e apaga o banco no final. Os dados reais não são tocados.
 *
 *   C:\xampp\php\php.exe tests\run_tests.php      (ou tests\run_tests.bat)
 *
 * Saída: lista de testes OK/FALHOU e código de saída 0 (tudo ok) ou 1.
 */

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

$raiz = realpath(__DIR__ . '/..');
$php = PHP_BINARY;
// Usa a mesma senha do MySQL do sistema, se definida (definir_senha_mysql.ps1)
if (is_file($raiz . '/api/config.local.php')) require $raiz . '/api/config.local.php';
$dbUser = defined('DB_USER') ? DB_USER : 'root';
$dbPass = defined('DB_PASS') ? DB_PASS : '';
$banco = 'espaco_guanais_teste_' . bin2hex(random_bytes(3));
$porta = 18000 + random_int(0, 999);
$base = "http://127.0.0.1:$porta/api/";
$senhaAdmin = 'Teste#Automatico2026';

$ok = 0; $falhas = [];
function checar($nome, $cond, $detalhe = '') {
    global $ok, $falhas;
    if ($cond) { $ok++; echo "  OK      $nome\n"; }
    else { $falhas[] = $nome; echo "  FALHOU  $nome" . ($detalhe !== '' ? "  →  $detalhe" : '') . "\n"; }
}

// ---------- cliente HTTP com cookie de sessão ----------
class Cliente {
    private $cookies;
    public function __construct() { $this->cookies = tempnam(sys_get_temp_dir(), 'gck'); }
    public function __destruct() { @unlink($this->cookies); }
    public function req($metodo, $url, $dados = null) {
        global $base;
        $ch = curl_init($base . $url);
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => $metodo, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30,
            CURLOPT_COOKIEJAR => $this->cookies, CURLOPT_COOKIEFILE => $this->cookies,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        ]);
        if ($dados !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($dados));
        $corpo = curl_exec($ch);
        $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return ['s' => $status, 'd' => json_decode((string)$corpo, true) ?? [], 'raw' => $corpo];
    }
    public function login($u, $s) { return $this->req('POST', 'auth.php', ['usuario' => $u, 'senha' => $s]); }
}

// ---------- preparar banco descartável ----------
echo "Banco de teste: $banco\n";
$pdo = new PDO('mysql:host=localhost;charset=utf8mb4', $dbUser, $dbPass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$sql = file_get_contents($raiz . '/sql/database.sql');
$sql = preg_replace('/CREATE DATABASE IF NOT EXISTS espaco_guanais\b/', "CREATE DATABASE $banco", $sql);
$sql = preg_replace('/USE espaco_guanais;/', "USE $banco;", $sql);
if (strpos($sql, $banco) === false) { fwrite(STDERR, "database.sql inesperado\n"); exit(1); }

$servidor = null;
$codigo = 1;
try {
    $pdo->exec($sql);
    $pdo->exec("USE $banco");
    $pdo->prepare("UPDATE usuarios SET senha = ? WHERE usuario = 'admin'")->execute([password_hash($senhaAdmin, PASSWORD_BCRYPT)]);
    $pdo->prepare("INSERT INTO usuarios (usuario, senha, nome, tipo) VALUES ('psi1', ?, 'Psi Um', 'psicologa'), ('psi2', ?, 'Psi Dois', 'psicologa')")
        ->execute([password_hash($senhaAdmin, PASSWORD_BCRYPT), password_hash($senhaAdmin, PASSWORD_BCRYPT)]);
    $psi1 = (int)$pdo->query("SELECT id FROM usuarios WHERE usuario='psi1'")->fetchColumn();
    $psi2 = (int)$pdo->query("SELECT id FROM usuarios WHERE usuario='psi2'")->fetchColumn();
    // psicólogas podem ver/criar pacientes e atendimentos
    $perm = $pdo->prepare("INSERT INTO permissoes (usuario_id, modulo, acao, permitido) VALUES (?, ?, ?, 1)");
    foreach ([$psi1, $psi2] as $u) foreach (['pacientes', 'atendimentos'] as $m) foreach (['visualizar', 'criar', 'editar'] as $a) $perm->execute([$u, $m, $a]);

    // ---------- subir servidor de teste ----------
    $env = array_merge(getenv(), ['GUANAIS_TEST_DB' => $banco]);
    $servidor = proc_open([$php, '-S', "127.0.0.1:$porta", '-t', $raiz], [1 => ['file', 'NUL', 'w'], 2 => ['file', 'NUL', 'w']], $pipes, $raiz, $env);
    for ($i = 0; $i < 50; $i++) { if (@fsockopen('127.0.0.1', $porta)) break; usleep(100000); }

    $admin = new Cliente();

    echo "\n[Login e segurança]\n";
    $r = $admin->login('admin', 'errada');
    checar('senha errada é recusada', $r['s'] === 401);
    $r = $admin->login('admin', $senhaAdmin);
    checar('login do admin', $r['s'] === 200 && !empty($r['d']['success']), $r['raw']);
    checar('senha forte não pede troca', isset($r['d']['data']['trocar_senha']) && $r['d']['data']['trocar_senha'] === false);
    $anon = new Cliente();
    checar('API sem login responde 401', $anon->req('GET', 'pacientes.php')['s'] === 401);

    $atacante = new Cliente();
    for ($i = 0; $i < 5; $i++) $atacante->login('psi2', 'chute' . $i);
    $r = $atacante->login('psi2', $senhaAdmin);
    checar('6ª tentativa bloqueada mesmo com a senha certa (429)', $r['s'] === 429, (string)$r['s']);

    echo "\n[Pacientes, pacote e agenda]\n";
    $r = $admin->req('POST', 'pacientes.php', [
        'nome' => 'Ana & Cia', 'data_nascimento' => '1990-05-10', 'telefone' => '71999990000',
        'psicologa_responsavel_id' => $psi1, 'lgpd_aceite' => true,
        'pacote' => ['tipo_pacote' => 'Mensal', 'total_sessoes' => 4, 'data_inicio' => '2030-03-04', 'valor_total' => 400,
                     'forma_pagamento' => 'Pix', 'unidade' => 'ANIMO', 'lancar_financeiro' => false,
                     'agendar' => ['primeira_data' => '2030-03-04', 'hora' => '14:00', 'frequencia' => 'semanal', 'quantidade' => 4]]
    ]);
    $ana = $r['d']['data'] ?? [];
    checar('cadastro de paciente com pacote', $r['s'] === 201, $r['raw']);
    checar('4 sessões agendadas automaticamente', count($ana['sessoes_geradas']['criadas'] ?? []) === 4);
    checar('aceite LGPD registrado', !empty($ana['lgpd_aceite_em']) && ($ana['lgpd_versao'] ?? '') === '1.0');

    // nome com "&" não é codificado duas vezes ao reeditar
    $r = $admin->req('PUT', 'pacientes.php', ['id' => $ana['id'], 'nome' => 'Ana &amp; Cia', 'data_nascimento' => '1990-05-10', 'telefone' => '71999990000', 'psicologa_responsavel_id' => $psi1]);
    $nomeBanco = $pdo->query("SELECT nome FROM pacientes WHERE id = " . $pdo->quote($ana['id']))->fetchColumn();
    checar('texto não é codificado duas vezes (&amp;)', $nomeBanco === 'Ana &amp; Cia', $nomeBanco);

    $r = $admin->req('POST', 'pacientes.php', ['nome' => 'Bruno', 'data_nascimento' => '1985-01-01', 'telefone' => '71988880000', 'psicologa_responsavel_id' => $psi2]);
    $bruno = $r['d']['data'] ?? [];

    $sessao = ['paciente_id' => $ana['id'], 'paciente_nome' => 'Ana', 'data_atendimento' => '2030-03-04', 'hora_atendimento' => '14:30',
               'tipo_pacote' => 'Mensal', 'data_inicio_pacote' => '2030-03-04', 'status' => 'Agendado', 'unidade' => 'ANIMO'];
    $r = $admin->req('POST', 'atendimentos.php', $sessao);
    checar('conflito de horário detectado (409)', $r['s'] === 409 && !empty($r['d']['details']));
    checar('mesmo horário liberado com confirmação', $admin->req('POST', 'atendimentos.php', $sessao + ['ignorar_conflito' => true])['s'] === 201);
    checar('horário inválido recusado', $admin->req('POST', 'atendimentos.php', array_merge($sessao, ['hora_atendimento' => '25:00']))['s'] === 400);

    $lista = $admin->req('GET', 'atendimentos.php?nome=Ana')['d']['data']['atendimentos'] ?? [];
    $primeira = null; $segunda = null;
    foreach ($lista as $a) {
        if ($a['data_atendimento'] === '04/03/2030' && $a['hora_atendimento'] === '14:00') $primeira = $a;
        if ($a['data_atendimento'] === '11/03/2030') $segunda = $a;
    }
    checar('listagem não carrega prontuários', $primeira && !array_key_exists('evolucao', $primeira));
    $r = $admin->req('PATCH', 'atendimentos.php', ['id_atendimento' => $segunda['id_atendimento'] ?? '', 'status' => 'Reagendado', 'nova_data' => '2030-03-12', 'nova_hora' => '09:00']);
    checar('reagendamento cria nova sessão', !empty($r['d']['data']['nova_sessao_id']), $r['raw']);
    $admin->req('PATCH', 'atendimentos.php', ['id_atendimento' => $primeira['id_atendimento'] ?? '', 'status' => 'Confirmado']);

    $pac = $admin->req('GET', 'pacientes.php?id=' . $ana['id'] . '&completo=true')['d']['data']['pacote'] ?? [];
    checar('acompanhamento: 1 realizada, 3 restantes', ($pac['sessoes_realizadas'] ?? -1) === 1 && ($pac['sessoes_restantes'] ?? -1) === 3,
        json_encode(['r' => $pac['sessoes_realizadas'] ?? null, 'rest' => $pac['sessoes_restantes'] ?? null]));

    echo "\n[Pagamento do pacote]\n";
    checar('pacote começa pendente', ($pac['status_pagamento'] ?? '') === 'Pendente');
    $r = $admin->req('POST', 'pacotes.php', ['acao' => 'pagamento', 'pacote_id' => $pac['id'], 'valor' => 150, 'forma_pagamento' => 'Pix', 'data' => '2030-03-04']);
    checar('pagamento parcial', ($r['d']['data']['status_pagamento'] ?? '') === 'Parcial' && abs(($r['d']['data']['saldo_pagamento'] ?? 0) - 250) < 0.01, $r['raw']);
    checar('pagamento acima do saldo recusado', $admin->req('POST', 'pacotes.php', ['acao' => 'pagamento', 'pacote_id' => $pac['id'], 'valor' => 300])['s'] === 400);
    $r = $admin->req('POST', 'pacotes.php', ['acao' => 'pagamento', 'pacote_id' => $pac['id'], 'valor' => 250, 'forma_pagamento' => 'Dinheiro']);
    checar('pacote quitado', ($r['d']['data']['status_pagamento'] ?? '') === 'Pago');
    $rec = $admin->req('GET', 'pacotes.php?recibo=' . urlencode($pac['id']))['d']['data'] ?? [];
    checar('recibo com os 2 pagamentos', count($rec['pagamentos'] ?? []) === 2 && abs(($rec['valor_pago'] ?? 0) - 400) < 0.01);
    $fin = (int)$pdo->query("SELECT COUNT(*) FROM financeiro WHERE pacote_id = " . $pdo->quote($pac['id']))->fetchColumn();
    checar('pagamentos lançados no financeiro', $fin === 2);

    echo "\n[Prontuário e auditoria]\n";
    $admin->req('GET', 'atendimentos.php?id=' . urlencode($primeira['id_atendimento']));
    $log = (int)$pdo->query("SELECT COUNT(*) FROM log_auditoria WHERE modulo='prontuario' AND acao='visualizar'")->fetchColumn();
    checar('abrir prontuário fica registrado', $log >= 1);

    echo "\n[Psicóloga vê só os próprios pacientes]\n";
    $p1 = new Cliente();
    $r = $p1->login('psi1', $senhaAdmin);
    checar('outro usuário entra normalmente pelo mesmo computador', $r['s'] === 200, (string)$r['s']);
    $nomes = array_column($p1->req('GET', 'pacientes.php')['d']['data'] ?? [], 'nome');
    checar('psi1 vê a própria paciente', in_array('Ana &amp; Cia', $nomes, true), json_encode($nomes));
    checar('psi1 não vê paciente de outra psicóloga', !in_array('Bruno', $nomes, true));
    checar('psi1 não abre ficha de outra psicóloga', $p1->req('GET', 'pacientes.php?id=' . $bruno['id'])['s'] === 404);
    $ats = $p1->req('GET', 'atendimentos.php')['d']['data']['atendimentos'] ?? [];
    checar('psi1 só recebe sessões das próprias pacientes', count($ats) > 0 && count(array_filter($ats, function ($a) use ($ana) { return $a['paciente_id'] !== $ana['id']; })) === 0);

    echo "\n[Indicadores e repasse]\n";
    $ind = $admin->req('GET', 'indicadores.php?tipo=dashboard');
    checar('indicadores do dashboard', $ind['s'] === 200 && array_key_exists('taxa_faltas', $ind['d']['data']['mes'] ?? []), substr((string)$ind['raw'], 0, 300));
    $rep = $admin->req('GET', 'indicadores.php?tipo=repasse&mes=2030-03&percentual=50')['d']['data'] ?? [];
    $linhaPsi1 = array_values(array_filter($rep['psicologas'] ?? [], function ($g) use ($psi1) { return $g['psicologa_id'] === $psi1; }))[0] ?? null;
    // 1 sessão realizada de um pacote de R$400 com 4 sessões = R$100; repasse 50% = R$50
    checar('repasse: 1 sessão = R$100, repasse R$50', $linhaPsi1 && abs($linhaPsi1['valor_bruto'] - 100) < 0.01 && abs($linhaPsi1['repasse'] - 50) < 0.01, json_encode($linhaPsi1));

    echo "\n[Sessão]\n";
    checar('logout encerra a sessão', $admin->req('DELETE', 'auth.php')['s'] === 200 && $admin->req('GET', 'pacientes.php')['s'] === 401);

    $codigo = $falhas ? 1 : 0;
} catch (Throwable $e) {
    echo "\nERRO na execução dos testes: " . $e->getMessage() . "\n";
    $codigo = 1;
} finally {
    if ($servidor) { proc_terminate($servidor); proc_close($servidor); }
    try { $pdo->exec("DROP DATABASE IF EXISTS $banco"); } catch (Throwable $e) { echo "Aviso: não consegui apagar $banco\n"; }
}

echo "\n" . str_repeat('-', 50) . "\n";
echo "$ok teste(s) OK, " . count($falhas) . " falha(s)\n";
if ($falhas) echo "Falharam: " . implode('; ', $falhas) . "\n";
exit($codigo);
