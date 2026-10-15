<?php
/**
 * backup_agendado.php
 * Chamado pelo Agendador de Tarefas do Windows a cada 30 min (e pelo backup.bat).
 * Só roda pelo terminal. Faz o backup se o agendamento estiver ativo, já passou do
 * horário configurado e ainda não houve backup agendado com sucesso hoje.
 *
 *   php backup_agendado.php          -> respeita o horário configurado
 *   php backup_agendado.php --agora  -> faz o backup imediatamente
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
$_SERVER['REQUEST_METHOD'] = 'CLI';
require __DIR__ . '/config.php';
require __DIR__ . '/backup_lib.php';

$agora = in_array('--agora', $argv ?? [], true);
$cfg = backupLerConfig();

if (!$agora && !backupHorarioDevido($cfg)) {
    exit(0);
}

$r = backupExecutar($agora ? 'manual (terminal)' : 'agendado');
$linha = '[' . $r['quando'] . '] ' . ($r['sucesso'] ? 'OK ' . $r['arquivo'] : 'ERRO ' . $r['erro']);
foreach ($r['destinos'] as $d) {
    $linha .= ' | ' . $d['pasta'] . ': ' . ($d['ok'] ? 'ok' : $d['erro']);
}
echo $linha . PHP_EOL;
@file_put_contents($cfg['pasta_local'] . '\\backup.log', $linha . PHP_EOL, FILE_APPEND);
exit($r['sucesso'] ? 0 : 1);
