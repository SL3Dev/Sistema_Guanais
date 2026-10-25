<?php
/**
 * backup.php
 * Configuração do backup em nuvem (OneDrive / Google Drive / pasta externa).
 * Exclusivo para usuários do tipo administrador.
 * Espaço Guanais - Sistema de Gestão Clínica
 */

require_once 'config.php';
require_once 'backup_lib.php';

startSession();
requireAuth();
if (!empty($_SESSION['trocar_senha'])) {
    errorResponse('Troque sua senha para continuar usando o sistema', 403);
}
if (($_SESSION['tipo'] ?? '') !== 'admin') {
    errorResponse('Apenas administradores podem configurar o backup', 403);
}

function backupStatus() {
    $cfg = backupLerConfig();
    $publico = $cfg;
    $publico['tem_senha_zip'] = !empty($cfg['senha_zip']);
    unset($publico['senha_zip']);

    return [
        'config' => $publico,
        'nuvens_detectadas' => backupDetectarNuvens(),
        'onedrive_rodando' => backupProcessoRodando('OneDrive.exe'),
        'googledrive_rodando' => backupProcessoRodando('GoogleDriveFS.exe'),
        'tarefa_agendada' => backupTarefaAgendada(),
        'arquivos' => backupListarLocais(),
        'pasta_nuvem' => BACKUP_PASTA_NUVEM
    ];
}

$method = getRequestMethod();

switch ($method) {
    case 'GET':
        // Download de um backup local
        if (isset($_GET['baixar'])) {
            $nome = basename((string)$_GET['baixar']);
            if (!preg_match('/^espaco_guanais_[0-9_\-]+\.(zip|sql)$/', $nome)) {
                errorResponse('Arquivo inválido', 400);
            }
            $caminho = backupLerConfig()['pasta_local'] . '\\' . $nome;
            if (!is_file($caminho)) errorResponse('Arquivo não encontrado', 404);

            registrarLogAuditoria('configuracoes', 'editar', 'backup', 'Download do backup ' . $nome);
            header_remove('Content-Type');
            header('Content-Type: application/octet-stream');
            header('Content-Length: ' . filesize($caminho));
            header('Content-Disposition: attachment; filename="' . $nome . '"');
            header('Cache-Control: private, no-store');
            readfile($caminho);
            exit;
        }
        successResponse(backupStatus(), 'Status do backup');
        break;

    case 'PUT':
        // Salvar configuração
        $input = getJsonInput();
        validarCsrf($input);
        $cfg = backupLerConfig();

        try {
            $destinos = [];
            foreach ((array)($input['destinos'] ?? []) as $d) {
                if (trim((string)$d) === '') continue;
                $destinos[] = backupValidarDestino($d);
            }
            $cfg['destinos'] = array_values(array_unique($destinos));
        } catch (InvalidArgumentException $e) {
            errorResponse($e->getMessage(), 400);
        }

        if (isset($input['horario'])) {
            if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $input['horario'])) errorResponse('Horário inválido', 400);
            $cfg['horario'] = $input['horario'];
        }
        if (isset($input['retencao_dias'])) {
            $cfg['retencao_dias'] = max(1, min(365, intval($input['retencao_dias'])));
        }
        if (isset($input['ativo'])) {
            $cfg['ativo'] = (bool)$input['ativo'];
        }
        // Senha do .zip: só muda se enviada; "remover_senha_zip" apaga
        if (!empty($input['remover_senha_zip'])) {
            $cfg['senha_zip'] = '';
        } elseif (isset($input['senha_zip']) && $input['senha_zip'] !== '') {
            if (strlen($input['senha_zip']) < 8) errorResponse('A senha do backup deve ter pelo menos 8 caracteres', 400);
            $cfg['senha_zip'] = (string)$input['senha_zip'];
        }

        try {
            backupSalvarConfig($cfg);
            // Agendamento ligado precisa da tarefa do Windows
            $avisoTarefa = null;
            if ($cfg['ativo'] && !backupTarefaAgendada()) {
                try { backupCriarTarefa(); } catch (RuntimeException $e) { $avisoTarefa = $e->getMessage(); }
            }
        } catch (RuntimeException $e) {
            errorResponse($e->getMessage(), 500);
        }

        registrarLogAuditoria('configuracoes', 'editar', 'backup', 'Configuração de backup: ' . count($cfg['destinos']) . ' destino(s), ' . ($cfg['ativo'] ? 'agendado às ' . $cfg['horario'] : 'agendamento desligado'));
        $status = backupStatus();
        $status['aviso_tarefa'] = $avisoTarefa;
        successResponse($status, $avisoTarefa ? 'Configuração salva, mas o agendamento não pôde ser criado' : 'Configuração de backup salva');
        break;

    case 'POST':
        $input = getJsonInput();
        validarCsrf($input);
        $acao = $input['acao'] ?? '';

        if ($acao === 'executar') {
            @set_time_limit(300);
            $r = backupExecutar('manual', $_SESSION['nome'] ?? $_SESSION['usuario'] ?? null);
            registrarLogAuditoria('configuracoes', 'editar', 'backup', $r['sucesso'] ? 'Backup manual: ' . $r['arquivo'] : 'Backup manual falhou');
            if (!$r['sucesso']) errorResponse('O backup falhou: ' . $r['erro'], 500);
            successResponse(['resultado' => $r, 'status' => backupStatus()], 'Backup concluído');
        }

        if ($acao === 'testar_destino') {
            try {
                $pasta = backupValidarDestino($input['pasta'] ?? '') . '\\' . BACKUP_PASTA_NUVEM;
                if (!is_dir($pasta) && !@mkdir($pasta, 0700, true)) throw new InvalidArgumentException('Sem permissão para criar a pasta de backup');
                $teste = $pasta . '\\.teste_escrita';
                if (@file_put_contents($teste, 'ok') === false) throw new InvalidArgumentException('Sem permissão de escrita nessa pasta');
                @unlink($teste);
            } catch (InvalidArgumentException $e) {
                errorResponse($e->getMessage(), 400);
            }
            successResponse(['pasta' => $pasta], 'Pasta OK: o sistema consegue gravar nela');
        }

        if ($acao === 'remover_agendamento') {
            backupRemoverTarefa();
            $cfg = backupLerConfig();
            $cfg['ativo'] = false;
            backupSalvarConfig($cfg);
            registrarLogAuditoria('configuracoes', 'editar', 'backup', 'Agendamento de backup removido');
            successResponse(backupStatus(), 'Agendamento removido');
        }

        errorResponse('Ação inválida', 400);
        break;

    default:
        errorResponse('Método não permitido', 405);
}
