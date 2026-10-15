/**
 * backup.js - Configurações > Backup na Nuvem (somente administradores)
 * Espaço Guanais - Sistema de Gestão Clínica
 * Scripts clássicos carregados em ordem pelo index.html (escopo global compartilhado).
 */

// ---------- Configurações: termo LGPD e dados do recibo ----------
async function carregarConfigTermoRecibo() {
    if (!document.getElementById('cfgTermoTexto')) return;
    try {
        const [termo, cfgs] = await Promise.all([
            obterTermoLgpd(true),
            apiRequest('configuracoes.php', 'GET', null, true)
        ]);
        const mapa = Object.fromEntries((cfgs.data || []).map(c => [c.chave, c.valor]));
        document.getElementById('cfgTermoVersao').value = termo?.versao || '1.0';
        document.getElementById('cfgTermoTexto').value = textoPlano(termo?.texto || '');
        document.getElementById('cfgReciboCnpj').value = textoPlano(mapa.recibo_cnpj);
        document.getElementById('cfgReciboEndereco').value = textoPlano(mapa.recibo_endereco);
        document.getElementById('cfgReciboResponsavel').value = textoPlano(mapa.recibo_responsavel);
    } catch (e) { /* sem permissão de configurações */ }
}

async function salvarConfigTermoRecibo(qual) {
    const pares = qual === 'termo'
        ? [['termo_lgpd_versao', document.getElementById('cfgTermoVersao').value.trim() || '1.0'],
           ['termo_lgpd_texto', document.getElementById('cfgTermoTexto').value.trim()]]
        : [['recibo_cnpj', document.getElementById('cfgReciboCnpj').value.trim()],
           ['recibo_endereco', document.getElementById('cfgReciboEndereco').value.trim()],
           ['recibo_responsavel', document.getElementById('cfgReciboResponsavel').value.trim()]];
    if (qual === 'termo' && !pares[1][1]) { mostrarToast('O texto do termo não pode ficar vazio', 'warning'); return; }
    try {
        for (const [chave, valor] of pares) {
            await apiRequest('configuracoes.php', 'PUT', { chave, valor });
        }
        mostrarToast(qual === 'termo' ? 'Termo LGPD salvo' : 'Dados do recibo salvos');
        if (qual === 'termo') { await obterTermoLgpd(true); renderPacientes(); }
    } catch (e) { /* toast já exibido */ }
}

document.addEventListener('DOMContentLoaded', () => {
    document.querySelector('[data-bs-target="#configDados"]')?.addEventListener('shown.bs.tab', carregarConfigTermoRecibo);
});

let backupStatusAtual = null;
let backupDestinosEdicao = [];

function formatarTamanho(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

function formatarDataHora(iso) {
    if (!iso) return '—';
    const [d, h] = iso.split(' ');
    return `${formataDataBR(d)} ${(h || '').slice(0, 5)}`;
}

function escaparHTML(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function carregarBackupNuvem() {
    try {
        const result = await apiRequest('backup.php');
        if (result.success) renderBackupNuvem(result.data);
    } catch (error) { /* toast já exibido */ }
}

function renderBackupNuvem(st) {
    backupStatusAtual = st;
    const cfg = st.config;
    backupDestinosEdicao = [...(cfg.destinos || [])];

    // Status dos aplicativos de sincronização
    const temOneDrive = (st.nuvens_detectadas || []).some(n => n.tipo === 'OneDrive');
    const avisos = [];
    if (temOneDrive && st.onedrive_rodando === false) {
        avisos.push(`<div class="alert alert-warning py-2 small mb-2"><i class="ph ph-warning me-1"></i><strong>O aplicativo OneDrive não está aberto.</strong> Os backups ficam no computador, mas só sobem para a nuvem quando o OneDrive estiver rodando e conectado à conta. Abra o OneDrive pelo menu Iniciar.</div>`);
    } else if (st.onedrive_rodando) {
        avisos.push(`<div class="alert alert-success py-2 small mb-2"><i class="ph ph-check-circle me-1"></i>OneDrive em execução — os backups gravados na pasta dele sobem para a conta conectada.</div>`);
    }
    if (!temOneDrive) {
        avisos.push(`<div class="alert alert-info py-2 small mb-2"><i class="ph ph-info me-1"></i>Nenhuma pasta do OneDrive encontrada. Instale/entre no OneDrive (ou Google Drive para computador) e clique em <a href="#" onclick="carregarBackupNuvem(); return false;">verificar de novo</a>.</div>`);
    }
    if (cfg.ativo && st.tarefa_agendada === false) {
        avisos.push(`<div class="alert alert-danger py-2 small mb-2"><i class="ph ph-x-circle me-1"></i>O backup automático está ligado, mas a tarefa do Windows não existe. Clique em <strong>Salvar configuração</strong> para recriá-la ou rode o <code>agendar_backup.bat</code>.</div>`);
    }
    document.getElementById('backupStatusNuvem').innerHTML = avisos.join('');

    // Pastas detectadas
    const nuvens = st.nuvens_detectadas || [];
    document.getElementById('backupNuvensDetectadas').innerHTML = nuvens.length
        ? nuvens.map(n => {
            const ativo = backupDestinosEdicao.includes(n.pasta);
            return `<div class="d-flex align-items-center justify-content-between border rounded p-2 mb-2">
                <div><strong>${n.tipo}</strong><br><small class="text-muted">${escaparHTML(n.pasta)}</small></div>
                ${ativo
                    ? '<span class="badge bg-success-subtle text-success-emphasis">Em uso</span>'
                    : `<button class="btn btn-sm btn-outline-primary" onclick="adicionarDestinoBackup(${JSON.stringify(n.pasta).replace(/"/g, '&quot;')})"><i class="ph ph-plus me-1"></i>Usar</button>`}
            </div>`;
        }).join('')
        : '<small class="text-muted">Nenhuma encontrada.</small>';

    renderDestinosBackup();

    document.getElementById('backupAtivo').checked = !!cfg.ativo;
    document.getElementById('backupHorario').value = cfg.horario || '12:30';
    document.getElementById('backupRetencao').value = cfg.retencao_dias || 30;
    document.getElementById('backupSenhaZip').value = '';
    document.getElementById('backupSenhaZipInfo').innerHTML = cfg.tem_senha_zip
        ? '<i class="ph ph-lock-key me-1"></i>Senha definida — os backups são criptografados (AES-256). <a href="#" onclick="removerSenhaZipBackup(); return false;">Remover senha</a><br><strong>Guarde essa senha: sem ela não é possível restaurar.</strong>'
        : 'Recomendado: com senha, o arquivo na nuvem fica criptografado (AES-256). Mínimo 8 caracteres.';

    // Último backup
    const u = cfg.ultimo;
    document.getElementById('backupUltimo').innerHTML = u
        ? `<div class="mb-2">${u.sucesso ? '<span class="badge bg-success">Sucesso</span>' : '<span class="badge bg-danger">Falhou</span>'}
               <span class="ms-1">${formatarDataHora(u.quando)} · ${escaparHTML(u.origem)}${u.usuario ? ' · ' + escaparHTML(u.usuario) : ''}</span></div>
           ${u.sucesso ? `<div>${escaparHTML(u.arquivo)} (${formatarTamanho(u.tamanho)})${u.protegido ? ' <i class="ph ph-lock-key" title="Protegido com senha"></i>' : ''}</div>` : `<div class="text-danger">${escaparHTML(u.erro)}</div>`}
           ${(u.destinos || []).map(d => `<div>${d.ok ? '✅' : '⚠️'} ${escaparHTML(d.pasta)}${d.ok ? '' : ' — ' + escaparHTML(d.erro)}</div>`).join('')}
           ${u.sucesso && !(u.destinos || []).length ? '<div class="text-warning">Salvo só neste computador (nenhum destino na nuvem).</div>' : ''}`
        : 'Nenhum backup feito pelo sistema ainda.';

    // Arquivos locais
    const arqs = st.arquivos || [];
    document.getElementById('backupArquivos').innerHTML = arqs.length
        ? arqs.map(a => `<li class="list-group-item d-flex justify-content-between align-items-center px-0">
            <span>${formatarDataHora(a.data)} <span class="text-muted">· ${formatarTamanho(a.tamanho)}</span></span>
            <a class="btn btn-sm btn-outline-secondary" href="${API_BASE_URL}backup.php?baixar=${encodeURIComponent(a.nome)}" title="Baixar"><i class="ph ph-download-simple"></i></a>
        </li>`).join('')
        : '<li class="list-group-item px-0 text-muted">Nenhum backup ainda.</li>';
}

function renderDestinosBackup() {
    const ul = document.getElementById('backupDestinos');
    ul.innerHTML = backupDestinosEdicao.length
        ? backupDestinosEdicao.map((d, i) => `<li class="list-group-item d-flex justify-content-between align-items-center">
            <small class="text-break me-2">${escaparHTML(d)}\\${backupStatusAtual?.pasta_nuvem || 'Backups_Sistema_Guanais'}</small>
            <span class="d-flex gap-1">
                <button class="btn btn-sm btn-outline-secondary" onclick="testarDestinoBackup(${i})" title="Testar gravação"><i class="ph ph-check-square"></i></button>
                <button class="btn btn-sm btn-outline-danger" onclick="removerDestinoBackup(${i})" title="Remover"><i class="ph ph-trash"></i></button>
            </span>
        </li>`).join('')
        : '<li class="list-group-item text-muted small">Nenhum destino — o backup ficará só neste computador.</li>';
}

function adicionarDestinoBackup(pasta) {
    const campo = document.getElementById('backupPastaManual');
    pasta = (pasta || campo.value || '').trim().replace(/[\\/]+$/, '');
    if (!pasta) { mostrarToast('Informe a pasta', 'warning'); return; }
    if (!backupDestinosEdicao.includes(pasta)) backupDestinosEdicao.push(pasta);
    campo.value = '';
    renderDestinosBackup();
    mostrarToast('Destino adicionado — clique em "Salvar configuração" para confirmar', 'info');
}

function removerDestinoBackup(i) {
    backupDestinosEdicao.splice(i, 1);
    renderDestinosBackup();
}

async function testarDestinoBackup(i) {
    try {
        const result = await apiRequest('backup.php', 'POST', { acao: 'testar_destino', pasta: backupDestinosEdicao[i] });
        if (result.success) mostrarToast(result.message);
    } catch (error) { /* toast já exibido */ }
}

async function salvarBackupNuvem(extra = {}) {
    const payload = {
        destinos: backupDestinosEdicao,
        ativo: document.getElementById('backupAtivo').checked,
        horario: document.getElementById('backupHorario').value,
        retencao_dias: parseInt(document.getElementById('backupRetencao').value, 10) || 30,
        ...extra
    };
    const senha = document.getElementById('backupSenhaZip').value;
    if (senha) payload.senha_zip = senha;
    try {
        const result = await apiRequest('backup.php', 'PUT', payload);
        if (result.success) {
            mostrarToast(result.message, result.data.aviso_tarefa ? 'warning' : 'success');
            if (result.data.aviso_tarefa) mostrarToast(result.data.aviso_tarefa + ' — rode o agendar_backup.bat como administrador.', 'warning');
            renderBackupNuvem(result.data);
        }
    } catch (error) { /* toast já exibido */ }
}

function removerSenhaZipBackup() {
    if (!confirm('Remover a senha? Os próximos backups ficarão sem criptografia.')) return;
    salvarBackupNuvem({ remover_senha_zip: true });
}

async function executarBackupAgora() {
    const btn = document.getElementById('btnBackupAgora');
    btn.disabled = true;
    const original = btn.innerHTML;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Gerando backup...';
    try {
        const result = await apiRequest('backup.php', 'POST', { acao: 'executar' });
        if (result.success) {
            const r = result.data.resultado;
            const falhas = (r.destinos || []).filter(d => !d.ok).length;
            mostrarToast(falhas ? `Backup criado, mas ${falhas} destino(s) falharam` : 'Backup concluído com sucesso', falhas ? 'warning' : 'success');
            renderBackupNuvem(result.data.status);
        }
    } catch (error) {
        carregarBackupNuvem();
    } finally {
        btn.disabled = false;
        btn.innerHTML = original;
    }
}
