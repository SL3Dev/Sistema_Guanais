<?php
/**
 * backup_lib.php
 * Lógica central de backup (usada pela tela de Configurações, pelo agendador e pelo backup.bat)
 * Espaço Guanais - Sistema de Gestão Clínica
 *
 * As configurações ficam em api/backup.local.json (específicas deste computador,
 * fora do git e bloqueadas para acesso web).
 */

define('BACKUP_CONFIG_FILE', __DIR__ . '/backup.local.json');
define('BACKUP_PASTA_NUVEM', 'Backups_Sistema_Guanais');
define('BACKUP_TAREFA', 'Backup Sistema Guanais');

function backupXamppDir() {
    // api -> Sistema_Guanais -> htdocs -> xampp
    $dir = realpath(__DIR__ . '/../../..');
    return $dir ?: 'C:\\xampp';
}

function backupConfigPadrao() {
    return [
        'ativo' => false,
        'horario' => '12:30',
        'retencao_dias' => 30,
        'pasta_local' => backupXamppDir() . '\\backups\\Sistema_Guanais',
        'destinos' => [],          // lista de pastas sincronizadas (OneDrive, Google Drive, HD externo)
        'senha_zip' => '',         // vazia = sem senha
        'ultimo' => null           // resultado da última execução
    ];
}

function backupLerConfig() {
    $cfg = backupConfigPadrao();
    if (is_file(BACKUP_CONFIG_FILE)) {
        $dados = json_decode((string)file_get_contents(BACKUP_CONFIG_FILE), true);
        if (is_array($dados)) $cfg = array_merge($cfg, $dados);
    }
    return $cfg;
}

function backupSalvarConfig($cfg) {
    $json = json_encode($cfg, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if (file_put_contents(BACKUP_CONFIG_FILE, $json, LOCK_EX) === false) {
        throw new RuntimeException('Não foi possível gravar a configuração de backup');
    }
}

// Pastas OneDrive / Google Drive encontradas neste computador
function backupDetectarNuvens() {
    $encontradas = [];
    $candidatas = array_filter([getenv('OneDrive'), getenv('OneDriveCommercial'), getenv('OneDriveConsumer')]);
    foreach (glob('C:\\Users\\*', GLOB_ONLYDIR) ?: [] as $perfil) {
        // Perfis de sistema/modelo do Windows não são contas reais
        if (in_array(strtolower(basename($perfil)), ['default', 'default user', 'public', 'all users', 'defaultapppool'], true)) continue;
        foreach (glob($perfil . '\\OneDrive*', GLOB_ONLYDIR) ?: [] as $od) $candidatas[] = $od;
    }
    foreach (array_unique(array_map('realpath', array_filter($candidatas, 'is_dir'))) as $dir) {
        if ($dir) $encontradas[] = ['tipo' => 'OneDrive', 'pasta' => $dir];
    }
    foreach (['G:\\Meu Drive', 'G:\\My Drive'] as $gd) {
        if (is_dir($gd)) { $encontradas[] = ['tipo' => 'Google Drive', 'pasta' => $gd]; break; }
    }
    return $encontradas;
}

function backupProcessoRodando($exe) {
    if (!function_exists('exec')) return null;
    @exec('tasklist /FI "IMAGENAME eq ' . $exe . '" /NH 2>NUL', $saida);
    return stripos(implode("\n", $saida ?? []), $exe) !== false;
}

function backupTarefaAgendada() {
    if (!function_exists('exec')) return null;
    @exec('schtasks /query /tn "' . BACKUP_TAREFA . '" 2>NUL', $saida, $codigo);
    return $codigo === 0;
}

// Cria/atualiza a tarefa do Windows: roda a cada 30 min e o script decide se está na hora
function backupCriarTarefa() {
    $php = backupXamppDir() . '\\php\\php.exe';
    $script = realpath(__DIR__ . '/backup_agendado.php');
    if (!is_file($php) || !$script) throw new RuntimeException('php.exe ou backup_agendado.php não encontrado');

    // /tr com aspas internas escapadas (\") como o schtasks exige
    $cmd ='schtasks /create /f /tn "' . BACKUP_TAREFA . '" /sc minute /mo 30 /tr "\"' . $php . '\" \"' . $script . '\"" 2>&1';
    exec($cmd, $saida, $codigo);
    if ($codigo !== 0) {
        throw new RuntimeException('O Windows recusou criar a tarefa: ' . trim(implode(' ', $saida)));
    }
}

function backupRemoverTarefa() {
    exec('schtasks /delete /f /tn "' . BACKUP_TAREFA . '" 2>&1', $saida, $codigo);
    return $codigo === 0;
}

// Valida uma pasta de destino escolhida pelo admin
function backupValidarDestino($pasta) {
    $pasta = rtrim(trim((string)$pasta), '\\/');
    if (!preg_match('/^[A-Za-z]:\\\\/', $pasta) && !preg_match('/^\\\\\\\\/', $pasta)) {
        throw new InvalidArgumentException("Caminho inválido: \"$pasta\". Use um caminho completo, ex.: C:\\Users\\nome\\OneDrive");
    }
    if (preg_match('/[<>"|?*]/', substr($pasta, 2))) {
        throw new InvalidArgumentException("O caminho \"$pasta\" contém caracteres não permitidos");
    }
    $htdocs = realpath(backupXamppDir() . '\\htdocs');
    $real = realpath($pasta);
    if ($htdocs && $real && stripos($real, $htdocs) === 0) {
        throw new InvalidArgumentException('O destino não pode ficar dentro do htdocs (ficaria acessível pela web)');
    }
    if (!is_dir($pasta)) {
        throw new InvalidArgumentException("A pasta \"$pasta\" não existe neste computador");
    }
    return $pasta;
}

function backupHorarioDevido($cfg, $agora = null) {
    $agora = $agora ?: new DateTime();
    if (empty($cfg['ativo'])) return false;
    $hoje = $agora->format('Y-m-d');
    $ultimoOk = $cfg['ultimo']['data_agendado'] ?? null;
    return $agora->format('H:i') >= ($cfg['horario'] ?? '12:30') && $ultimoOk !== $hoje;
}

/**
 * Executa o backup: dump -> .zip (com senha opcional) -> cópia para os destinos -> limpeza.
 * Retorna o resumo da execução (também gravado em backup.local.json).
 */
function backupExecutar($origem = 'manual', $usuarioNome = null) {
    $cfg = backupLerConfig();
    $inicio = microtime(true);
    $resultado = [
        'quando' => date('Y-m-d H:i:s'),
        'origem' => $origem,
        'usuario' => $usuarioNome,
        'sucesso' => false,
        'arquivo' => null,
        'tamanho' => 0,
        'destinos' => [],
        'erro' => null
    ];

    $tmpCnf = null;
    $sqlTmp = null;
    try {
        $dump = backupXamppDir() . '\\mysql\\bin\\mysqldump.exe';
        if (!is_file($dump)) throw new RuntimeException("mysqldump não encontrado em $dump");

        $local = $cfg['pasta_local'];
        if (!is_dir($local) && !@mkdir($local, 0700, true)) throw new RuntimeException("Não foi possível criar $local");

        // Credenciais em arquivo temporário (não aparecem na lista de processos)
        $tmpCnf = tempnam(sys_get_temp_dir(), 'gcnf');
        $esc = function ($v) { return str_replace(['\\', '"'], ['\\\\', '\\"'], $v); };
        file_put_contents($tmpCnf, "[client]\nuser=\"" . $esc(DB_USER) . "\"\npassword=\"" . $esc(DB_PASS) . "\"\nhost=\"" . $esc(DB_HOST) . "\"\n");

        $base = 'espaco_guanais_' . date('Y-m-d_His');
        $sqlTmp = sys_get_temp_dir() . DIRECTORY_SEPARATOR . $base . '.sql';
        $cmd = '"' . $dump . '" --defaults-extra-file="' . $tmpCnf . '" --single-transaction --routines --triggers --default-character-set=utf8mb4 '
             . escapeshellarg(DB_NAME) . ' --result-file="' . $sqlTmp . '" 2>&1';
        exec($cmd, $saidaDump, $codigo);
        if ($codigo !== 0 || !is_file($sqlTmp) || filesize($sqlTmp) === 0) {
            throw new RuntimeException('mysqldump falhou: ' . trim(implode(' ', $saidaDump)));
        }

        // Compacta (e protege com senha, se configurada)
        $zipPath = $local . '\\' . $base . '.zip';
        $zip = new ZipArchive();
        if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('Não foi possível criar o arquivo .zip');
        }
        $zip->addFile($sqlTmp, $base . '.sql');
        if (!empty($cfg['senha_zip'])) {
            $zip->setPassword($cfg['senha_zip']);
            $zip->setEncryptionName($base . '.sql', ZipArchive::EM_AES_256);
        }
        if (!$zip->close()) throw new RuntimeException('Falha ao gravar o .zip');

        $resultado['arquivo'] = basename($zipPath);
        $resultado['tamanho'] = filesize($zipPath);
        $resultado['protegido'] = !empty($cfg['senha_zip']);

        // Copia para cada destino (pasta sincronizada com a nuvem)
        foreach ($cfg['destinos'] as $destino) {
            $pasta = rtrim($destino, '\\') . '\\' . BACKUP_PASTA_NUVEM;
            $item = ['pasta' => $pasta, 'ok' => false, 'erro' => null];
            if (!is_dir(rtrim($destino, '\\'))) {
                $item['erro'] = 'Pasta não encontrada (unidade desconectada?)';
            } elseif (!is_dir($pasta) && !@mkdir($pasta, 0700, true)) {
                $item['erro'] = 'Sem permissão para criar a pasta';
            } elseif (!@copy($zipPath, $pasta . '\\' . basename($zipPath))) {
                $item['erro'] = 'Falha ao copiar o arquivo';
            } else {
                $item['ok'] = true;
                backupLimparAntigos($pasta, $cfg['retencao_dias']);
            }
            $resultado['destinos'][] = $item;
        }

        backupLimparAntigos($local, $cfg['retencao_dias']);
        $resultado['sucesso'] = true;
    } catch (Throwable $e) {
        $resultado['erro'] = $e->getMessage();
    } finally {
        if ($tmpCnf && is_file($tmpCnf)) @unlink($tmpCnf);
        if ($sqlTmp && is_file($sqlTmp)) @unlink($sqlTmp);
    }

    $resultado['duracao_s'] = round(microtime(true) - $inicio, 1);
    if ($origem === 'agendado' && $resultado['sucesso']) $resultado['data_agendado'] = date('Y-m-d');
    elseif (!empty($cfg['ultimo']['data_agendado'])) $resultado['data_agendado'] = $cfg['ultimo']['data_agendado'];

    // Mantém o histórico das últimas 20 execuções
    $cfg = backupLerConfig();
    $cfg['ultimo'] = $resultado;
    $cfg['historico'] = array_slice(array_merge([$resultado], $cfg['historico'] ?? []), 0, 20);
    try { backupSalvarConfig($cfg); } catch (Throwable $e) { /* resultado ainda é retornado */ }

    return $resultado;
}

function backupLimparAntigos($pasta, $dias) {
    $dias = max(1, intval($dias));
    $limite = time() - $dias * 86400;
    foreach (array_merge(glob($pasta . '\\espaco_guanais_*.zip') ?: [], glob($pasta . '\\espaco_guanais_*.sql') ?: []) as $arq) {
        if (filemtime($arq) < $limite) @unlink($arq);
    }
}

function backupListarLocais() {
    $cfg = backupLerConfig();
    $arquivos = [];
    foreach (array_merge(glob($cfg['pasta_local'] . '\\espaco_guanais_*.zip') ?: [], glob($cfg['pasta_local'] . '\\espaco_guanais_*.sql') ?: []) as $arq) {
        $arquivos[] = ['nome' => basename($arq), 'tamanho' => filesize($arq), 'data' => date('Y-m-d H:i:s', filemtime($arq))];
    }
    usort($arquivos, function ($a, $b) { return strcmp($b['data'], $a['data']); });
    return array_slice($arquivos, 0, 30);
}
