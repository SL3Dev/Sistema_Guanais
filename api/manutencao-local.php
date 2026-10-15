<?php
// Limpeza disponivel somente no terminal local, nunca por HTTP.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
$_SERVER['REQUEST_METHOD'] = 'CLI';
require __DIR__ . '/config.php';
try {
    if (DB_HOST !== 'localhost' || DB_NAME !== 'espaco_guanais' || DB_USER !== 'root') {
        throw new RuntimeException('Configuracao personalizada: limpeza automatica requer MySQL local, banco espaco_guanais e usuario root.');
    }
    $pdo = new PDO('mysql:host=localhost;port=3306;charset=utf8mb4', DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $exists = $pdo->query("SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = 'espaco_guanais'")->fetchColumn();
    $mode = $argv[1] ?? '';
    if ($mode === '--check') {
        echo $exists ? 'EXISTE' : 'NOVO';
        exit(0);
    }
    if ($mode !== '--reset' && $mode !== '--create') throw new RuntimeException('Modo invalido.');
    if ($mode === '--create' && $exists) exit(0);
    $sql = file_get_contents(__DIR__ . '/../sql/database.sql');
    if (!$sql) throw new RuntimeException('Script SQL ausente ou vazio.');
    if ($mode === '--reset') $pdo->exec('DROP DATABASE IF EXISTS espaco_guanais');
    $pdo->exec($sql);
    $stmt = $pdo->prepare("UPDATE espaco_guanais.usuarios SET senha = ? WHERE usuario = 'admin'");
    $stmt->execute([password_hash('0301', PASSWORD_DEFAULT)]);
    if (file_put_contents(__DIR__ . '/.installation-id', bin2hex(random_bytes(16)), LOCK_EX) === false) {
        throw new RuntimeException('Nao foi possivel renovar a identificacao das sessoes.');
    }
    echo "Banco inicializado.\n";
} catch (Throwable $e) {
    fwrite(STDERR, $e->getMessage() . PHP_EOL);
    exit(1);
}
