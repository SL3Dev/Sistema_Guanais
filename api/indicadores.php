<?php
/**
 * indicadores.php
 * Indicadores do dashboard e relatório de repasse por psicóloga
 * Espaço Guanais - Sistema de Gestão Clínica
 *
 *   GET indicadores.php?tipo=dashboard
 *   GET indicadores.php?tipo=repasse&mes=AAAA-MM&percentual=50&incluir_faltas=1
 *
 * Psicóloga logada vê apenas os próprios números.
 */

require_once 'config.php';

startSession();
requireAuth();

$db = Database::getInstance()->getConnection();
ensureSchemaPacotesStatus($db);

if (getRequestMethod() !== 'GET') {
    errorResponse('Método não permitido', 405);
}

$psicologaId = psicologaLogadaId();
// Filtro SQL por psicóloga (alias p = pacientes)
$filtroPsi = $psicologaId ? ' AND p.psicologa_responsavel_id = ' . intval($psicologaId) : '';

function percentual($parte, $total) {
    return $total > 0 ? round($parte * 100 / $total, 1) : null;
}

function contagemStatus($db, $inicio, $fim, $filtroPsi) {
    $stmt = $db->prepare("SELECT a.status, COUNT(*) AS n FROM atendimentos a
                          LEFT JOIN pacientes p ON p.id = a.paciente_id
                          WHERE a.data_atendimento BETWEEN ? AND ? $filtroPsi GROUP BY a.status");
    $stmt->execute([$inicio, $fim]);
    $c = [];
    foreach ($stmt->fetchAll() as $r) $c[$r['status']] = intval($r['n']);
    return $c;
}

function indicadoresStatus($c) {
    $realizadas = ($c['Confirmado'] ?? 0) + ($c['Exceção Justificada'] ?? 0);
    $faltas = $c['Falta'] ?? 0;
    $cancel = $c['Cancelado'] ?? 0;
    $base = $realizadas + $faltas;
    return [
        'realizadas' => $realizadas,
        'faltas' => $faltas,
        'canceladas' => $cancel,
        'taxa_faltas' => percentual($faltas, $base),
        'taxa_cancelamento' => percentual($cancel, $base + $cancel)
    ];
}

$tipo = $_GET['tipo'] ?? 'dashboard';

if ($tipo === 'dashboard') {
    requirePermission('atendimentos', 'visualizar');

    $hoje = new DateTime('today');
    $mesIni = (clone $hoje)->modify('first day of this month')->format('Y-m-d');
    $mesFim = (clone $hoje)->modify('last day of this month')->format('Y-m-d');
    $antIni = (clone $hoje)->modify('first day of last month')->format('Y-m-d');
    $antFim = (clone $hoje)->modify('last day of last month')->format('Y-m-d');

    $mes = indicadoresStatus(contagemStatus($db, $mesIni, $mesFim, $filtroPsi));
    $anterior = indicadoresStatus(contagemStatus($db, $antIni, $antFim, $filtroPsi));

    // Ocupação: sessões de pé (agendadas/confirmadas) nesta semana e na próxima
    $semIni = (clone $hoje)->modify('monday this week');
    $semana = function ($ini) use ($db, $filtroPsi) {
        $fim = (clone $ini)->modify('+6 days');
        $stmt = $db->prepare("SELECT COUNT(*) FROM atendimentos a LEFT JOIN pacientes p ON p.id = a.paciente_id
                              WHERE a.data_atendimento BETWEEN ? AND ? AND a.status IN ('Agendado','Confirmado','Exceção Justificada') $filtroPsi");
        $stmt->execute([$ini->format('Y-m-d'), $fim->format('Y-m-d')]);
        return intval($stmt->fetchColumn());
    };
    $sessoesSemana = $semana($semIni);
    $sessoesProxima = $semana((clone $semIni)->modify('+7 days'));

    // Renovação: pacotes que terminaram nos últimos 90 dias e foram seguidos de um novo pacote
    $stmt = $db->prepare("SELECT pa.id, pa.paciente_id, pa.data_fim,
                                 EXISTS(SELECT 1 FROM pacotes n WHERE n.paciente_id = pa.paciente_id AND n.id <> pa.id
                                        AND n.data_inicio >= DATE_SUB(pa.data_fim, INTERVAL 10 DAY)
                                        AND n.data_inicio <= DATE_ADD(pa.data_fim, INTERVAL 30 DAY)) AS renovou
                          FROM pacotes pa JOIN pacientes p ON p.id = pa.paciente_id
                          WHERE pa.data_fim BETWEEN DATE_SUB(CURDATE(), INTERVAL 90 DAY) AND CURDATE()
                            AND pa.status <> 'Cancelado' $filtroPsi");
    $stmt->execute();
    $terminados = $stmt->fetchAll();
    $renovados = count(array_filter($terminados, function ($r) { return (int)$r['renovou'] === 1; }));

    // Ticket médio dos pacotes criados nos últimos 90 dias
    $stmt = $db->prepare("SELECT AVG(pa.valor_total) FROM pacotes pa JOIN pacientes p ON p.id = pa.paciente_id
                          WHERE pa.valor_total > 0 AND pa.data_inicio >= DATE_SUB(CURDATE(), INTERVAL 90 DAY) $filtroPsi");
    $stmt->execute();
    $ticket = $stmt->fetchColumn();

    successResponse([
        'mes' => $mes,
        'mes_anterior' => $anterior,
        'sessoes_semana' => $sessoesSemana,
        'sessoes_proxima_semana' => $sessoesProxima,
        'pacotes_terminados_90d' => count($terminados),
        'pacotes_renovados_90d' => $renovados,
        'taxa_renovacao' => percentual($renovados, count($terminados)),
        'ticket_medio' => $ticket !== null ? round(floatval($ticket), 2) : null
    ], 'Indicadores');
}

if ($tipo === 'repasse') {
    requirePermission('financeiro', 'visualizar');

    $mes = $_GET['mes'] ?? date('Y-m');
    if (!preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $mes)) errorResponse('Mês inválido', 400);
    $ini = $mes . '-01';
    $fim = (new DateTime($ini))->modify('last day of this month')->format('Y-m-d');
    $pct = max(0, min(100, floatval($_GET['percentual'] ?? 50)));
    $incluirFaltas = !empty($_GET['incluir_faltas']);

    $status = $incluirFaltas ? "('Confirmado','Exceção Justificada','Falta')" : "('Confirmado','Exceção Justificada')";
    $stmt = $db->prepare("SELECT a.id_atendimento, a.paciente_id, a.paciente_nome, a.data_atendimento, a.status,
                                 p.psicologa_responsavel_id, u.nome AS psicologa_nome
                          FROM atendimentos a
                          LEFT JOIN pacientes p ON p.id = a.paciente_id
                          LEFT JOIN usuarios u ON u.id = p.psicologa_responsavel_id
                          WHERE a.data_atendimento BETWEEN ? AND ? AND a.status IN $status $filtroPsi
                          ORDER BY u.nome, a.data_atendimento");
    $stmt->execute([$ini, $fim]);
    $sessoes = $stmt->fetchAll();

    // Valor da sessão = valor do pacote vigente na data / nº de sessões do pacote
    $pacoteDaData = $db->prepare("SELECT valor_total, total_sessoes, tipo_pacote FROM pacotes
                                  WHERE paciente_id = ? AND data_inicio <= ? AND (data_fim IS NULL OR data_fim >= ?)
                                    AND status <> 'Cancelado'
                                  ORDER BY data_inicio DESC LIMIT 1");
    $grupos = [];
    foreach ($sessoes as $s) {
        $pacoteDaData->execute([$s['paciente_id'], $s['data_atendimento'], $s['data_atendimento']]);
        $pac = $pacoteDaData->fetch();
        $valorSessao = 0.0;
        if ($pac && floatval($pac['valor_total']) > 0) {
            $n = !empty($pac['total_sessoes']) ? intval($pac['total_sessoes']) : sessoesPadraoPorTipo($pac['tipo_pacote']);
            $valorSessao = floatval($pac['valor_total']) / max(1, $n);
        }

        $chave = $s['psicologa_responsavel_id'] ?: 'sem';
        if (!isset($grupos[$chave])) {
            $grupos[$chave] = [
                'psicologa_id' => $s['psicologa_responsavel_id'] ? intval($s['psicologa_responsavel_id']) : null,
                'psicologa_nome' => $s['psicologa_nome'] ?: 'Sem psicóloga vinculada',
                'realizadas' => 0, 'faltas' => 0, 'sem_valor' => 0,
                'valor_bruto' => 0.0, 'pacientes' => []
            ];
        }
        $g = &$grupos[$chave];
        if ($s['status'] === 'Falta') $g['faltas']++; else $g['realizadas']++;
        if ($valorSessao <= 0) $g['sem_valor']++;
        $g['valor_bruto'] += $valorSessao;
        $g['pacientes'][$s['paciente_id']] = true;
        unset($g);
    }

    $linhas = [];
    $totais = ['realizadas' => 0, 'faltas' => 0, 'valor_bruto' => 0.0, 'repasse' => 0.0];
    foreach ($grupos as $g) {
        $g['valor_bruto'] = round($g['valor_bruto'], 2);
        $g['repasse'] = round($g['valor_bruto'] * $pct / 100, 2);
        $g['clinica'] = round($g['valor_bruto'] - $g['repasse'], 2);
        $g['pacientes'] = count($g['pacientes']);
        foreach (['realizadas', 'faltas', 'valor_bruto', 'repasse'] as $k) $totais[$k] += $g[$k];
        $linhas[] = $g;
    }
    $totais['valor_bruto'] = round($totais['valor_bruto'], 2);
    $totais['repasse'] = round($totais['repasse'], 2);

    successResponse([
        'mes' => $mes,
        'percentual' => $pct,
        'incluir_faltas' => $incluirFaltas,
        'psicologas' => $linhas,
        'totais' => $totais
    ], 'Repasse por psicóloga');
}

errorResponse('Tipo de indicador inválido', 400);
