<?php
/**
 * ferramentas/redefinir_senha.php
 * Redefine a senha de um usuário para a senha padrão de instalação (0301)
 * e libera um eventual bloqueio por tentativas erradas.
 * No próximo login o sistema OBRIGA a troca por uma senha nova.
 *
 * Só funciona pelo terminal deste computador (nunca pela web):
 *   C:\xampp\php\php.exe ferramentas\redefinir_senha.php            (usuário admin)
 *   C:\xampp\php\php.exe ferramentas\redefinir_senha.php maria      (outro usuário)
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
$_SERVER['REQUEST_METHOD'] = 'CLI';
require __DIR__ . '/../api/config.php';

$usuario = $argv[1] ?? 'admin';
$db = Database::getInstance()->getConnection();

$stmt = $db->prepare("SELECT id, nome FROM usuarios WHERE usuario = ?");
$stmt->execute([$usuario]);
$u = $stmt->fetch();
if (!$u) {
    fwrite(STDERR, "Usuário \"$usuario\" não encontrado.\n");
    exit(1);
}

$db->prepare("UPDATE usuarios SET senha = ?, ativo = 1 WHERE id = ?")->execute([password_hash('0301', PASSWORD_BCRYPT), $u['id']]);
try {
    $db->prepare("DELETE FROM login_tentativas WHERE usuario = ? AND sucesso = 0")->execute([$usuario]);
} catch (PDOException $e) { /* tabela ainda não existe */ }

try {
    ensureLogAuditoriaTable($db);
    $db->prepare("INSERT INTO log_auditoria (usuario_id, usuario_nome, modulo, acao, registro_id, registro_descricao) VALUES (?, ?, 'usuarios', 'editar', ?, ?)")
       ->execute([$u['id'], 'Terminal local', $u['id'], 'Senha redefinida pelo terminal (redefinir_senha.php)']);
} catch (PDOException $e) { /* auditoria é opcional */ }

echo "Senha de \"$usuario\" ({$u['nome']}) redefinida para 0301.\n";
echo "Entre no sistema: ele vai pedir uma senha nova imediatamente.\n";
