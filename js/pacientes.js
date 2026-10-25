/**
 * pacientes.js - Pacientes, visão geral, status, pacotes, WhatsApp e status da sessão
 * Espaço Guanais - Sistema de Gestão Clínica
 * Scripts clássicos carregados em ordem pelo index.html (escopo global compartilhado).
 */

// ========== PACIENTES ==========
function renderPacientes() {
    let busca = document.getElementById('buscaPaciente')?.value.toLowerCase() || '';
    let filtroStatus = document.getElementById('filtroStatusPaciente')?.value || '';
    let filtered = dados.pacientes.filter(p =>
        (p.nome.toLowerCase().includes(busca) || (p.cpf || '').includes(busca) || (p.telefone || '').includes(busca)) &&
        (!filtroStatus || (p.status || 'Ativo') === filtroStatus)
    );
    let html = '';

    const podeEditar = userHasPermission('pacientes', 'editar');
    const podeExcluir = userHasPermission('pacientes', 'excluir');

    filtered.forEach(p => {
        const pr = p.pacote_resumo;
        const pacoteCell = pr
            ? `<div class="small fw-semibold">${pr.tipo_pacote} · ${pr.sessoes_consumidas}/${pr.sessoes_estimadas}</div>
               <div class="progress" style="height:5px; min-width:80px;"><div class="progress-bar ${pr.sessoes_restantes === 0 || pr.vencido ? 'bg-warning' : 'bg-success'}" style="width:${pr.sessoes_estimadas ? Math.min(100, pr.sessoes_consumidas * 100 / pr.sessoes_estimadas) : 0}%"></div></div>`
            : '<span class="text-muted small">Sem pacote</span>';
        html += `<tr onclick="selecionarPacienteLista('${p.id}')" style="cursor:pointer;">
            <td>${p.id}</td>
            <td><div class="tabela-paciente-cell">${avatarChip(p.nome)}<span>${escaparHtml(p.nome)}</span></div></td>
            <td>${escaparHtml(p.telefone)}</td>
            <td>${calcularIdade(p.data_nascimento)}</td>
            <td><span class="badge-custom ${badgeClasseStatusPaciente(p.status)}">${p.status || 'Ativo'}</span>${situacaoLgpd(p, termoLgpdCache?.versao) !== 'ok' ? ' <i class="ph ph-shield-warning text-warning" title="Termo LGPD pendente"></i>' : ''}</td>
            <td>${pacoteCell}</td>
            <td onclick="event.stopPropagation()">
                ${p.telefone ? `<button class="btn btn-sm btn-outline-success" onclick="abrirWhatsAppPaciente('${p.id}'); return false;" title="Conversar no WhatsApp"><i class="bi bi-whatsapp"></i></button>` : ''}
                ${podeEditar ? `<button class="btn btn-sm btn-outline" onclick="editarPaciente('${p.id}'); return false;" title="Editar"><i class="bi bi-pencil"></i></button>` : ''}
                <button class="btn btn-sm btn-outline-primary" onclick="irParaProntuarioPaciente('${p.id}', '${(p.nome || '').replace(/'/g, "\\'")}'); return false;" title="Abrir prontuário">
                    <i class="bi bi-journal-medical"></i>
                </button>
                ${podeExcluir ? `<button class="btn btn-sm btn-outline text-danger" onclick="excluirPaciente('${p.id}'); return false;" title="Excluir paciente"><i class="bi bi-trash"></i></button>` : ''}
            </td>
        </tr>`;
    });
    document.getElementById('pacientesTbody').innerHTML = html || '<tr><td colspan="7" class="text-center py-3 text-muted">Nenhum paciente encontrado</td></tr>';
    document.getElementById('pacientesCount').innerText = filtered.length;
    document.getElementById('dashAtivos').innerText = dados.pacientes.length;
    renderizarAlertasAgenda();
}

async function editarPaciente(id) {
    let p = null;

    try {
        const result = await apiRequest(`pacientes.php?id=${id}&completo=true`);
        p = result?.data || null;
    } catch (error) {
        p = dados.pacientes.find(x => x.id === id);
    }

    if (!p) return;

    await carregarPsicologasResponsaveis();

    resetPacienteForm();
    document.getElementById('pacId').value = p.id;
    document.getElementById('pacStatus').value = p.status || 'Ativo';
    await preencherLgpdFormulario(p);
    document.getElementById('pacPacoteSec').classList.add('d-none');
    document.getElementById('modalPacienteTitulo').innerHTML = '<i class="ph ph-pencil-simple me-2"></i>Editar Paciente';
    document.getElementById('pacNome').value = textoPlano(p.nome);
    document.getElementById('pacCpf').value = textoPlano(p.cpf);
    document.getElementById('pacNasc').value = formataDataISO(p.data_nascimento);
    document.getElementById('pacTel').value = textoPlano(p.telefone);
    document.getElementById('pacEmail').value = textoPlano(p.email);
    document.getElementById('pacEnd').value = textoPlano(p.endereco);
    document.getElementById('pacPsicologa').value = p.psicologa_responsavel_id || '';

    atualizarCardPsicologaResponsavel({
        nome: p.psicologa_nome || '',
        foto: p.psicologa_foto || '',
        email: p.psicologa_email || '',
        abordagem: p.psicologa_abordagem || '',
        tipo_psicoterapia: p.psicologa_tipo_psicoterapia || ''
    });
    destacarPacienteNaLista(p);
    
    // Mostrar botão de arquivos apenas para pacientes existentes
    const btnArq = document.getElementById('btnArquivosPaciente');
    if (btnArq) btnArq.classList.remove('d-none');

    if (p.responsavel_nome) {
        document.getElementById('respNome').value = textoPlano(p.responsavel_nome);
        document.getElementById('respTel').value = textoPlano(p.responsavel_telefone);
    }
    if (p.emergencia_nome) {
        document.getElementById('emergNome').value = textoPlano(p.emergencia_nome);
        document.getElementById('emergTel').value = textoPlano(p.emergencia_telefone);
        document.getElementById('emergParentesco').value = textoPlano(p.emergencia_parentesco);
        document.getElementById('emergInfoAdicionais').value = textoPlano(p.emergencia_info_adicionais);
    }
    let idade = calcularIdade(p.data_nascimento);
    document.getElementById('respSec').classList.toggle('d-none', idade >= 18);
    document.getElementById('emergSec').classList.toggle('d-none', idade < 18);

    bootstrap.Modal.getOrCreateInstance(document.getElementById('modalPaciente')).show();
}

async function excluirPaciente(id) {
    if (confirm('Excluir paciente?')) {
        const success = await excluirPacienteAPI(id);
        if (success) {
            renderPacientes();
            atualizarSelectPacientes();
        }
    }
}

function resetPacienteForm() {
    document.getElementById('pacienteForm').reset();
    document.getElementById('pacId').value = '';
    document.getElementById('respSec').classList.add('d-none');
    document.getElementById('emergSec').classList.remove('d-none');
    const btnArq = document.getElementById('btnArquivosPaciente');
    if (btnArq) btnArq.classList.add('d-none');
    const selectPsi = document.getElementById('pacPsicologa');
    if (selectPsi) selectPsi.value = '';
    atualizarCardPsicologaResponsavel(null);
    document.getElementById('pacStatus').value = 'Ativo';
    document.getElementById('pacLgpd').checked = false;
    document.getElementById('pacLgpdInfo').innerHTML = '';
    document.getElementById('pacPacoteSec').classList.remove('d-none');
    document.getElementById('pacComPacote').checked = false;
    document.getElementById('pacPacoteCampos').classList.add('d-none');
    document.getElementById('pacPacoteCampos').innerHTML = camposPacoteHTML('pacPct');
    prepararCamposPacote('pacPct');
    document.getElementById('modalPacienteTitulo').innerHTML = '<i class="ph ph-user-plus me-2"></i>Novo Paciente';
}

// Ponto único de cadastro: abre o modal limpo
async function abrirNovoPaciente() {
    await carregarPsicologasResponsaveis();
    resetPacienteForm();
    bootstrap.Modal.getOrCreateInstance(document.getElementById('modalPaciente')).show();
}

function fecharModalPaciente() {
    const modal = bootstrap.Modal.getInstance(document.getElementById('modalPaciente'));
    if (modal) modal.hide();
    resetPacienteForm();
}

// ---------- Status do paciente ----------
const STATUS_PACIENTE = ['Ativo', 'Em pausa', 'Alta', 'Desistência', 'Inativo'];
let pacienteVisaoAtualId = null;

function badgeClasseStatusPaciente(status) {
    switch (status || 'Ativo') {
        case 'Ativo': return 'badge-success';
        case 'Em pausa': return 'badge-warning';
        case 'Alta': return 'badge-info';
        default: return 'badge-danger';
    }
}

async function alterarStatusPaciente(novoStatus) {
    if (!pacienteVisaoAtualId || !novoStatus) return;
    try {
        const result = await apiRequest('pacientes.php', 'PATCH', { id: pacienteVisaoAtualId, status: novoStatus });
        if (result.success) {
            mostrarToast(`Status alterado para "${novoStatus}"`);
            const p = dados.pacientes.find(x => x.id === pacienteVisaoAtualId);
            if (p) p.status = novoStatus;
            renderPacientes();
        }
    } catch (error) {
        selecionarPacienteLista(pacienteVisaoAtualId);
    }
}

function fecharVisaoGeralPaciente() {
    document.getElementById('pacienteHighlightCard')?.classList.add('d-none');
    pacienteVisaoAtualId = null;
}

// ---------- Pacote ----------
function camposPacoteHTML(prefixo) {
    const hoje = hojeISO();
    return `
        <div class="row g-2">
            <div class="col-6">
                <label class="form-label">Tipo de pacote</label>
                <select id="${prefixo}Tipo" class="form-select" onchange="document.getElementById('${prefixo}Sessoes').value = ({Mensal:4, Quinzenal:2, Avulso:1})[this.value]">
                    <option>Mensal</option><option>Quinzenal</option><option>Avulso</option>
                </select>
            </div>
            <div class="col-6">
                <label class="form-label">Nº de sessões</label>
                <input type="number" min="1" id="${prefixo}Sessoes" class="form-control" value="4">
            </div>
            <div class="col-6">
                <label class="form-label">Início</label>
                <input type="date" id="${prefixo}Inicio" class="form-control" value="${hoje}">
            </div>
            <div class="col-6">
                <label class="form-label">Valor (R$)</label>
                <input type="number" min="0" step="0.01" id="${prefixo}Valor" class="form-control" placeholder="0,00">
            </div>
            <div class="col-6">
                <label class="form-label">Forma de pagamento</label>
                <select id="${prefixo}Forma" class="form-select">
                    <option>Pix</option><option>Dinheiro</option><option>Cartão Crédito</option><option>Cartão Débito</option>
                </select>
            </div>
            <div class="col-6">
                <label class="form-label">Unidade</label>
                <select id="${prefixo}Unidade" class="form-select">
                    <option>ESPAÇO GUANAIS</option><option>ANIMO</option>
                </select>
            </div>
            ${userHasPermission('financeiro', 'criar') ? `
            <div class="col-12">
                <div class="form-check mt-1">
                    <input class="form-check-input" type="checkbox" id="${prefixo}Financeiro" checked>
                    <label class="form-check-label small" for="${prefixo}Financeiro">Lançar o valor como receita no Financeiro</label>
                </div>
            </div>` : ''}
            ${userHasPermission('atendimentos', 'criar') ? `
            <div class="col-12">
                <div class="p-2 rounded-3 mt-1" style="background: rgba(59,130,196,0.06); border: 1px solid rgba(59,130,196,0.25);">
                    <div class="form-check form-switch mb-0">
                        <input class="form-check-input" type="checkbox" id="${prefixo}Agendar" checked onchange="document.getElementById('${prefixo}AgendaCampos').classList.toggle('d-none', !this.checked)">
                        <label class="form-check-label fw-semibold small" for="${prefixo}Agendar"><i class="ph ph-calendar-plus me-1"></i>Agendar todas as sessões agora</label>
                    </div>
                    <div id="${prefixo}AgendaCampos" class="row g-2 mt-1">
                        <div class="col-5">
                            <label class="form-label small mb-0">1ª sessão</label>
                            <input type="date" id="${prefixo}PrimeiraData" class="form-control form-control-sm" value="${hoje}">
                        </div>
                        <div class="col-3">
                            <label class="form-label small mb-0">Horário</label>
                            <input type="time" id="${prefixo}Hora" class="form-control form-control-sm" step="300">
                        </div>
                        <div class="col-4">
                            <label class="form-label small mb-0">Repetir</label>
                            <select id="${prefixo}Frequencia" class="form-select form-select-sm">
                                <option value="semanal">Toda semana</option>
                                <option value="quinzenal">A cada 15 dias</option>
                                <option value="mensal">Todo mês</option>
                            </select>
                        </div>
                        <div class="col-12"><small class="text-muted" id="${prefixo}AgendaResumo"></small></div>
                    </div>
                </div>
            </div>` : ''}
        </div>`;
}

// Atualiza o resumo "4 sessões: toda terça às 14:00, de 01/10 a 22/10" e sincroniza datas
function atualizarResumoAgendaPacote(prefixo) {
    const el = (s) => document.getElementById(prefixo + s);
    if (!el('Agendar')) return;
    const qtd = parseInt(el('Sessoes').value, 10) || 0;
    const primeira = el('PrimeiraData').value;
    const resumo = el('AgendaResumo');
    if (!primeira || !qtd) { resumo.textContent = ''; return; }

    const passoDias = { semanal: 7, quinzenal: 14 }[el('Frequencia').value];
    const d0 = new Date(primeira + 'T12:00:00');
    const ultima = new Date(d0);
    if (passoDias) ultima.setDate(ultima.getDate() + passoDias * (qtd - 1));
    else ultima.setMonth(ultima.getMonth() + (qtd - 1));

    const dias = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
    const fmt = (d) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    const hora = el('Hora').value;
    resumo.textContent = `${qtd} sessão(ões) "Agendado" — ${dias[d0.getDay()]}${hora ? ' às ' + hora : ' (sem horário)'}, de ${fmt(d0)} a ${fmt(ultima)}.`;
}

// Liga os eventos dos campos de pacote (tipo → nº de sessões e frequência; datas; resumo)
function prepararCamposPacote(prefixo) {
    const el = (s) => document.getElementById(prefixo + s);
    if (!el('Tipo')) return;
    const atualizar = () => atualizarResumoAgendaPacote(prefixo);
    el('Tipo').addEventListener('change', () => {
        if (el('Frequencia')) el('Frequencia').value = el('Tipo').value === 'Quinzenal' ? 'quinzenal' : 'semanal';
        atualizar();
    });
    el('Inicio').addEventListener('change', () => {
        if (el('PrimeiraData') && el('PrimeiraData').value < el('Inicio').value) el('PrimeiraData').value = el('Inicio').value;
        atualizar();
    });
    ['Sessoes', 'PrimeiraData', 'Hora', 'Frequencia'].forEach(s => el(s)?.addEventListener('change', atualizar));
    ['Sessoes', 'Hora'].forEach(s => el(s)?.addEventListener('input', atualizar));
    atualizar();
}

function lerCamposPacote(prefixo) {
    return {
        tipo_pacote: document.getElementById(`${prefixo}Tipo`).value,
        total_sessoes: parseInt(document.getElementById(`${prefixo}Sessoes`).value, 10) || null,
        data_inicio: document.getElementById(`${prefixo}Inicio`).value,
        valor_total: parseFloat(document.getElementById(`${prefixo}Valor`).value) || 0,
        forma_pagamento: document.getElementById(`${prefixo}Forma`).value,
        unidade: document.getElementById(`${prefixo}Unidade`).value,
        lancar_financeiro: !!document.getElementById(`${prefixo}Financeiro`)?.checked,
        agendar: document.getElementById(`${prefixo}Agendar`)?.checked ? {
            primeira_data: document.getElementById(`${prefixo}PrimeiraData`).value,
            hora: document.getElementById(`${prefixo}Hora`).value,
            frequencia: document.getElementById(`${prefixo}Frequencia`).value,
            quantidade: parseInt(document.getElementById(`${prefixo}Sessoes`).value, 10) || 1
        } : null
    };
}

function validarCamposPacote(pacote) {
    if (!pacote.data_inicio) { mostrarToast('Informe a data de início do pacote', 'warning'); return false; }
    if (pacote.agendar) {
        if (!pacote.agendar.primeira_data) { mostrarToast('Informe a data da 1ª sessão', 'warning'); return false; }
        if (pacote.agendar.primeira_data < pacote.data_inicio) { mostrarToast('A 1ª sessão não pode ser antes do início do pacote', 'warning'); return false; }
    }
    return true;
}

// Mostra o resultado do agendamento automático (quantas sessões e conflitos)
function informarSessoesGeradas(geradas, erro) {
    if (erro) { mostrarToast('Pacote salvo, mas as sessões não foram agendadas: ' + erro, 'warning'); return; }
    if (!geradas) return;
    const n = geradas.criadas.length;
    if (geradas.conflitos.length) {
        const lista = geradas.conflitos.map(c => `• ${c.nova_data} às ${c.nova_hora} — conflita com ${textoPlano(c.paciente_nome)} (${c.motivo})`).join('\n');
        alert(`${n} sessões agendadas.\n\nAtenção — ${geradas.conflitos.length} conflito(s) de horário:\n\n${lista}\n\nUse o botão de status na Agenda para reagendar as sessões em conflito.`);
    } else {
        mostrarToast(`${n} sessões agendadas sem conflitos`);
    }
}

function abrirNovoPacote() {
    if (!pacienteVisaoAtualId) return;
    document.getElementById('novoPacoteCampos').innerHTML = camposPacoteHTML('novoPct');
    prepararCamposPacote('novoPct');
    bootstrap.Modal.getOrCreateInstance(document.getElementById('modalNovoPacote')).show();
}

async function salvarNovoPacote() {
    const pacote = lerCamposPacote('novoPct');
    if (!validarCamposPacote(pacote)) return;
    try {
        const result = await apiRequest('pacotes.php', 'POST', { ...pacote, paciente_id: pacienteVisaoAtualId });
        if (result.success) {
            mostrarToast(result.message || 'Pacote criado com sucesso');
            bootstrap.Modal.getInstance(document.getElementById('modalNovoPacote'))?.hide();
            informarSessoesGeradas(result.data?.sessoes_geradas, result.data?.sessoes_erro);
            await Promise.all([carregarPacientes(), carregarAtendimentos()]);
            renderAgenda();
            if (result.data?.financeiro_id && typeof carregarFinanceiro === 'function') carregarFinanceiro();
            renderPacientes();
            selecionarPacienteLista(pacienteVisaoAtualId);
        }
    } catch (error) { /* toast já exibido */ }
}

function htmlResumoPacote(pacote) {
    const podeCriar = userHasPermission('pacientes', 'criar');
    const btnNovo = podeCriar ? `<button type="button" class="btn btn-sm btn-outline-primary" onclick="abrirNovoPacote()"><i class="ph ph-plus me-1"></i>Novo pacote</button>` : '';

    if (!pacote) {
        return `<div class="p-3 rounded-3 h-100 d-flex flex-column justify-content-center align-items-start gap-2" style="background: rgba(91,138,154,0.06); border: 1px dashed rgba(91,138,154,0.4);">
            <strong style="color:#4A707D;"><i class="ph ph-package me-1"></i>Nenhum pacote ativo</strong>
            <span class="text-muted small">Cadastre um pacote para acompanhar as sessões.</span>
            ${btnNovo}
        </div>`;
    }

    const total = pacote.sessoes_estimadas || 0;
    const consumidas = pacote.sessoes_consumidas ?? pacote.sessoes_realizadas ?? 0;
    const pct = pacote.progresso_percentual ?? (total ? Math.min(100, Math.round(consumidas * 100 / total)) : 0);
    const concluido = (pacote.sessoes_restantes || 0) === 0;
    const aviso = pacote.vencido
        ? '<span class="badge bg-danger-subtle text-danger-emphasis">Vencido</span>'
        : (concluido ? '<span class="badge bg-warning-subtle text-warning-emphasis">Concluído</span>' : '<span class="badge bg-success-subtle text-success-emphasis">Em andamento</span>');
    const valor = Number(pacote.valor_total || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const kpi = (rotulo, v, cor) => `<div class="col-4 col-md"><div class="p-2 bg-white rounded shadow-sm text-center"><small class="text-muted d-block">${rotulo}</small><strong class="${cor}">${v}</strong></div></div>`;

    return `<div class="p-3 rounded-3" style="background: rgba(79,109,96,0.06); border: 1px solid rgba(79,109,96,0.2);">
        <div class="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-2">
            <div>
                <strong style="color: var(--verde-escuro);"><i class="ph ph-package me-1"></i>Pacote ${pacote.tipo_pacote}</strong> ${aviso}
                <div class="text-muted small">${pacote.data_inicio}${pacote.data_fim ? ' até ' + pacote.data_fim : ''} · ${valor} · ${pacote.forma_pagamento || ''}</div>
            </div>
            ${btnNovo}
        </div>
        <div class="d-flex justify-content-between small mb-1"><span>Sessões utilizadas</span><strong>${consumidas} de ${total}</strong></div>
        <div class="progress mb-3" style="height:10px;"><div class="progress-bar ${concluido ? 'bg-warning' : 'bg-success'}" style="width:${pct}%"></div></div>
        <div class="row g-2">
            ${kpi('Realizadas', pacote.sessoes_realizadas || 0, 'text-success')}
            ${kpi('Faltas', pacote.sessoes_faltas || 0, 'text-danger')}
            ${kpi('Restantes', pacote.sessoes_restantes || 0, 'text-warning')}
            ${kpi('Agendadas', pacote.sessoes_agendadas || 0, 'text-primary')}
            ${kpi('Cancel./Reag.', (pacote.sessoes_canceladas || 0) + (pacote.sessoes_reagendadas || 0), 'text-muted')}
        </div>
        ${htmlPagamentoPacote(pacote)}
    </div>`;
}

// ---------- Termo de consentimento LGPD ----------
let termoLgpdCache = null;

async function obterTermoLgpd(recarregar = false) {
    if (!termoLgpdCache || recarregar) {
        try {
            const result = await apiRequest('pacientes.php?termo_lgpd=1', 'GET', null, true);
            termoLgpdCache = result.data;
        } catch (e) { termoLgpdCache = null; }
    }
    return termoLgpdCache;
}

// Situação do aceite: 'ok' (versão atual), 'antigo' (aceitou versão anterior) ou 'pendente'
function situacaoLgpd(p, versaoAtual) {
    if (!p?.lgpd_aceite_em) return 'pendente';
    return versaoAtual && p.lgpd_versao !== versaoAtual ? 'antigo' : 'ok';
}

function textoSituacaoLgpd(p, versaoAtual) {
    const sit = situacaoLgpd(p, versaoAtual);
    if (sit === 'pendente') return '<span class="text-danger"><i class="ph ph-warning me-1"></i>Termo LGPD pendente</span>';
    const data = formataDataBR(String(p.lgpd_aceite_em).slice(0, 10));
    if (sit === 'antigo') return `<span class="text-warning"><i class="ph ph-warning me-1"></i>Aceitou a versão ${escaparHtml(p.lgpd_versao)} em ${data} — o termo mudou para a ${escaparHtml(versaoAtual)}</span>`;
    return `<span class="text-success"><i class="ph ph-shield-check me-1"></i>Termo LGPD aceito em ${data} (v${escaparHtml(p.lgpd_versao)})</span>`;
}

async function preencherLgpdFormulario(p) {
    const termo = await obterTermoLgpd();
    const sit = situacaoLgpd(p, termo?.versao);
    document.getElementById('pacLgpd').checked = sit === 'ok';
    document.getElementById('pacLgpdInfo').innerHTML = p ? textoSituacaoLgpd(p, termo?.versao) : '';
}

async function abrirTermoLgpd() {
    const termo = await obterTermoLgpd(true);
    if (!termo) return;
    document.getElementById('termoLgpdVersao').textContent = `versão ${termo.versao}`;
    document.getElementById('termoLgpdTexto').textContent = textoPlano(termo.texto);
    bootstrap.Modal.getOrCreateInstance(document.getElementById('modalTermoLgpd')).show();
}

// Versão para impressão, com campos para nome, documento e assinatura
function imprimirTermoLgpd() {
    if (!termoLgpdCache) return;
    const nome = escaparHtml(document.getElementById('pacNome')?.value || '');
    const janela = window.open('', '_blank');
    if (!janela) { mostrarToast('Permita pop-ups para imprimir o termo', 'warning'); return; }
    janela.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Termo de consentimento LGPD</title>
<style>body{font-family:Georgia,serif;max-width:720px;margin:32px auto;padding:0 24px;line-height:1.55;color:#222}
.texto{white-space:pre-wrap}.linha{margin-top:40px}.linha div{border-top:1px solid #333;width:360px;padding-top:4px}
@media print{.noprint{display:none}}</style></head><body>
<div class="texto">${escaparHtml(textoPlano(termoLgpdCache.texto))}</div>
<p style="margin-top:24px">Versão do termo: ${escaparHtml(termoLgpdCache.versao)}</p>
<p>Nome do paciente: <strong>${nome || '______________________________________'}</strong></p>
<p>Responsável legal (se menor de idade): ______________________________________</p>
<p>Local e data: ____________________________, ____/____/________</p>
<div class="linha"><div>Assinatura</div></div>
<p class="noprint" style="text-align:center;margin-top:32px"><button onclick="window.print()">Imprimir</button></p>
</body></html>`);
    janela.document.close();
    setTimeout(() => janela.print(), 300);
}

// ---------- Pagamento do pacote ----------
function moedaBR(v) {
    return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function badgePagamento(situacao) {
    const classes = { 'Pago': 'bg-success-subtle text-success-emphasis', 'Parcial': 'bg-warning-subtle text-warning-emphasis', 'Pendente': 'bg-danger-subtle text-danger-emphasis' };
    return situacao && situacao !== 'Sem valor' ? `<span class="badge ${classes[situacao] || 'bg-secondary-subtle'}">${situacao}</span>` : '';
}

function htmlPagamentoPacote(pacote) {
    if (!pacote.status_pagamento || pacote.status_pagamento === 'Sem valor') return '';
    const podeLancar = userHasPermission('financeiro', 'criar') && pacote.saldo_pagamento > 0;
    const pct = pacote.valor_total > 0 ? Math.min(100, Math.round(pacote.valor_pago * 100 / pacote.valor_total)) : 0;
    return `<div class="mt-3 pt-3 border-top">
        <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-1">
            <span class="small"><i class="ph ph-currency-circle-dollar me-1"></i>Pagamento ${badgePagamento(pacote.status_pagamento)}</span>
            <span class="d-flex gap-1">
                ${podeLancar ? `<button class="btn btn-sm btn-outline-success" onclick="abrirPagamentoPacote()"><i class="ph ph-hand-coins me-1"></i>Registrar pagamento</button>` : ''}
                ${pacote.valor_pago > 0 ? `<button class="btn btn-sm btn-outline-secondary" onclick="emitirReciboPacote('${pacote.id}')"><i class="ph ph-receipt me-1"></i>Recibo</button>` : ''}
            </span>
        </div>
        <div class="d-flex justify-content-between small text-muted mb-1"><span>Pago ${moedaBR(pacote.valor_pago)} de ${moedaBR(pacote.valor_total)}</span>${pacote.saldo_pagamento > 0 ? `<span class="text-danger">Falta ${moedaBR(pacote.saldo_pagamento)}</span>` : ''}</div>
        <div class="progress" style="height:6px;"><div class="progress-bar bg-success" style="width:${pct}%"></div></div>
    </div>`;
}

let pacotePagamentoAtual = null;

async function abrirPagamentoPacote() {
    const result = await apiRequest(`pacientes.php?id=${pacienteVisaoAtualId}&completo=true`);
    const pacote = result?.data?.pacote;
    if (!pacote) return;
    pacotePagamentoAtual = pacote;
    document.getElementById('pagPacoteInfo').textContent = `Pacote ${pacote.tipo_pacote} — pago ${moedaBR(pacote.valor_pago)} de ${moedaBR(pacote.valor_total)}`;
    document.getElementById('pagValor').value = pacote.saldo_pagamento.toFixed(2);
    document.getElementById('pagValor').max = pacote.saldo_pagamento;
    document.getElementById('pagData').value = hojeISO();
    document.getElementById('pagForma').value = pacote.forma_pagamento || 'Pix';
    bootstrap.Modal.getOrCreateInstance(document.getElementById('modalPagamentoPacote')).show();
}

async function salvarPagamentoPacote() {
    if (!pacotePagamentoAtual) return;
    const valor = parseFloat(document.getElementById('pagValor').value);
    if (!(valor > 0)) { mostrarToast('Informe o valor recebido', 'warning'); return; }
    try {
        const result = await apiRequest('pacotes.php', 'POST', {
            acao: 'pagamento',
            pacote_id: pacotePagamentoAtual.id,
            valor,
            data: document.getElementById('pagData').value,
            forma_pagamento: document.getElementById('pagForma').value,
            unidade: document.getElementById('pagUnidade').value
        });
        if (result.success) {
            bootstrap.Modal.getInstance(document.getElementById('modalPagamentoPacote'))?.hide();
            mostrarToast(`Pagamento registrado — situação: ${result.data.status_pagamento}`);
            await Promise.all([carregarPacientes(), carregarFinanceiro()]);
            renderPacientes();
            selecionarPacienteLista(pacienteVisaoAtualId);
            if (result.data.status_pagamento === 'Pago' && confirm('Pacote quitado. Emitir o recibo agora?')) {
                emitirReciboPacote(pacotePagamentoAtual.id);
            }
        }
    } catch (error) { /* toast já exibido */ }
}

// Recibo: abre uma página de impressão (o navegador salva em PDF em "Imprimir > Salvar como PDF")
async function emitirReciboPacote(pacoteId) {
    const janela = window.open('', '_blank');
    if (!janela) { mostrarToast('Permita pop-ups para emitir o recibo', 'warning'); return; }
    janela.document.write('<p style="font-family:sans-serif">Gerando recibo...</p>');
    try {
        const result = await apiRequest(`pacotes.php?recibo=${encodeURIComponent(pacoteId)}`);
        const r = result.data;
        const p = r.pacote;
        const clinica = r.clinica || {};
        const nomeClinica = escaparHtml(textoPlano(clinica.nome_sistema || 'Espaço Guanais'));
        const pagador = escaparHtml(textoPlano(p.responsavel_nome || p.paciente_nome));
        const linhas = r.pagamentos.map(pg => `<tr><td>${pg.data}</td><td>${escaparHtml(pg.forma_pagamento)}</td><td style="text-align:right">${moedaBR(pg.valor)}</td></tr>`).join('');
        const numero = String(p.id).replace(/^pac_/, '');

        janela.document.open();
        janela.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Recibo ${numero}</title>
<style>
  body{font-family:Georgia,'Times New Roman',serif;color:#222;max-width:720px;margin:32px auto;padding:0 24px;line-height:1.5}
  h1{font-size:22px;margin:0}.topo{display:flex;justify-content:space-between;border-bottom:2px solid #4F6D60;padding-bottom:12px;margin-bottom:20px}
  .valor{font-size:20px;font-weight:bold;color:#4F6D60}table{width:100%;border-collapse:collapse;margin:16px 0}
  td,th{border-bottom:1px solid #ddd;padding:6px 4px;text-align:left;font-size:14px}.muted{color:#666;font-size:13px}
  .assinatura{margin-top:64px;text-align:center}.assinatura div{border-top:1px solid #333;width:320px;margin:0 auto;padding-top:4px}
  @media print{.noprint{display:none}body{margin:0 auto}}
</style></head><body>
<div class="topo"><div><h1>${nomeClinica}</h1>
  ${clinica.recibo_cnpj ? `<div class="muted">CNPJ/CPF: ${escaparHtml(textoPlano(clinica.recibo_cnpj))}</div>` : ''}
  ${clinica.recibo_endereco ? `<div class="muted">${escaparHtml(textoPlano(clinica.recibo_endereco))}</div>` : ''}</div>
  <div style="text-align:right"><strong>RECIBO</strong><div class="muted">Nº ${escaparHtml(numero)}</div><div class="valor">${moedaBR(r.valor_pago)}</div></div></div>
<p>Recebemos de <strong>${pagador}</strong>${p.responsavel_nome ? `, responsável por <strong>${escaparHtml(textoPlano(p.paciente_nome))}</strong>` : ''}${p.paciente_cpf ? ` (CPF ${escaparHtml(textoPlano(p.paciente_cpf))})` : ''},
a importância de <strong>${moedaBR(r.valor_pago)}</strong> referente ao pacote <strong>${escaparHtml(p.tipo_pacote)}</strong>
de ${p.total_sessoes || ''} sessão(ões) de psicoterapia, período de ${p.data_inicio}${p.data_fim ? ' a ' + p.data_fim : ''}.</p>
<table><thead><tr><th>Data</th><th>Forma de pagamento</th><th style="text-align:right">Valor</th></tr></thead><tbody>${linhas}</tbody></table>
<p class="muted">Valor do pacote: ${moedaBR(p.valor_total)} · Situação: ${r.status_pagamento}${r.saldo_pagamento > 0 ? ` · Saldo a pagar: ${moedaBR(r.saldo_pagamento)}` : ''}</p>
<p>Emitido em ${r.emitido_em}.</p>
<div class="assinatura"><div>${escaparHtml(textoPlano(clinica.recibo_responsavel || nomeClinica))}</div></div>
<p class="noprint" style="text-align:center;margin-top:32px"><button onclick="window.print()" style="padding:8px 20px;font-size:15px">Imprimir / Salvar em PDF</button></p>
</body></html>`);
        janela.document.close();
        setTimeout(() => janela.print(), 400);
    } catch (error) {
        janela.close();
    }
}

function htmlSessoesRecentes(sessoes) {
    if (!sessoes || !sessoes.length) return '<small class="text-muted">Nenhuma sessão registrada.</small>';
    const podeEditar = userHasPermission('atendimentos', 'editar');
    return `<small class="text-muted fw-semibold d-block mb-1">Últimas sessões</small>
        <ul class="list-group list-group-flush small">
        ${sessoes.map(s => `<li class="list-group-item d-flex justify-content-between align-items-center px-0 py-1">
            <span>${s.data_atendimento}${s.hora_atendimento ? ' ' + s.hora_atendimento : ''} <span class="text-muted">· ${s.unidade || ''}</span></span>
            <span class="d-flex align-items-center gap-1">
                <span class="badge-custom ${badgeClassePorStatus(s.status)}">${s.status}</span>
                ${podeEditar ? `<button class="btn btn-sm btn-link p-0 ms-1" onclick="abrirStatusSessao('${s.id_atendimento}')" title="Alterar status"><i class="bi bi-arrow-repeat"></i></button>` : ''}
            </span>
        </li>`).join('')}
        </ul>`;
}

// ---------- WhatsApp ----------
// Abre o WhatsApp (web ou app) com a mensagem pronta; nada é enviado sem o usuário confirmar lá.
function linkWhatsApp(telefone, mensagem) {
    let digitos = String(telefone || '').replace(/\D/g, '');
    if (digitos.length < 10) return null;
    if (!digitos.startsWith('55') || digitos.length <= 11) digitos = '55' + digitos;
    return `https://wa.me/${digitos}?text=${encodeURIComponent(mensagem)}`;
}

function primeiroNome(nome) {
    return textoPlano(nome).trim().split(/\s+/)[0] || '';
}

function abrirWhatsAppSessao(idAtendimento) {
    const a = dados.atendimentos.find(x => String(x.id_atendimento) === String(idAtendimento));
    if (!a) return;
    const unidade = a.unidade === 'ANIMO' ? 'Ânimo' : 'Espaço Guanais';
    const msg = `Olá, ${primeiroNome(a.paciente_nome)}! Passando para lembrar da sua sessão no dia ${dataHoraSessao(a)}, na unidade ${unidade}. Podemos confirmar sua presença?`;
    const url = linkWhatsApp(a.telefone_paciente, msg);
    if (!url) { mostrarToast('Paciente sem telefone válido cadastrado', 'warning'); return; }
    window.open(url, '_blank', 'noopener');
}

function abrirWhatsAppPaciente(pacienteId) {
    const p = dados.pacientes.find(x => String(x.id) === String(pacienteId));
    if (!p) return;
    const url = linkWhatsApp(p.telefone, `Olá, ${primeiroNome(p.nome)}! Tudo bem? Aqui é do Espaço Guanais.`);
    if (!url) { mostrarToast('Paciente sem telefone válido cadastrado', 'warning'); return; }
    window.open(url, '_blank', 'noopener');
}

// ---------- Status da sessão ----------
function abrirStatusSessao(id) {
    let a = dados.atendimentos.find(x => String(x.id_atendimento) === String(id));
    document.getElementById('statusSessaoId').value = id;
    document.getElementById('statusSessaoValor').value = a?.status || 'Confirmado';
    document.getElementById('statusSessaoInfo').textContent = textoPlano(a ? `${a.paciente_nome} — ${dataHoraSessao(a)} (${a.unidade})` : `Sessão ${id}`);
    document.getElementById('statusSessaoNovaData').value = '';
    document.getElementById('statusSessaoNovaHora').value = a?.hora_atendimento || '';
    document.getElementById('statusSessaoMotivo').value = '';
    toggleCamposStatusSessao();
    bootstrap.Modal.getOrCreateInstance(document.getElementById('modalStatusSessao')).show();
}

function toggleCamposStatusSessao() {
    const st = document.getElementById('statusSessaoValor').value;
    document.getElementById('statusSessaoNovaDataBox').classList.toggle('d-none', st !== 'Reagendado');
    document.getElementById('statusSessaoMotivoBox').classList.toggle('d-none', !['Reagendado', 'Cancelado'].includes(st));
}

async function salvarStatusSessao() {
    const id = document.getElementById('statusSessaoId').value;
    const status = document.getElementById('statusSessaoValor').value;
    const payload = { id_atendimento: id, status };
    const motivo = document.getElementById('statusSessaoMotivo').value.trim();
    if (motivo) payload.motivo = motivo;
    if (status === 'Reagendado') {
        const novaData = document.getElementById('statusSessaoNovaData').value;
        if (!novaData) { mostrarToast('Informe a nova data da sessão', 'warning'); return; }
        payload.nova_data = novaData;
        payload.nova_hora = document.getElementById('statusSessaoNovaHora').value || '';
    }
    await enviarStatusSessao(payload);
}

async function enviarStatusSessao(payload) {
    try {
        const result = await apiRequest('atendimentos.php', 'PATCH', payload);
        if (result.success) {
            mostrarToast(result.message || 'Status atualizado');
            bootstrap.Modal.getInstance(document.getElementById('modalStatusSessao'))?.hide();
            await Promise.all([carregarAtendimentos(), carregarPacientes()]);
            renderAgenda();
            renderPacientes();
            if (pacienteVisaoAtualId) selecionarPacienteLista(pacienteVisaoAtualId);
        }
    } catch (error) {
        if (error.status === 409 && Array.isArray(error.details) && confirmarConflitoHorario(error.details)) {
            return enviarStatusSessao({ ...payload, ignorar_conflito: true });
        }
    }
}

document.getElementById('pacienteForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    let id = document.getElementById('pacId').value || null;
    let idade = calcularIdade(document.getElementById('pacNasc').value);
    
    let paciente = {
        id: id,
        nome: document.getElementById('pacNome').value,
        cpf: document.getElementById('pacCpf').value,
        data_nascimento: document.getElementById('pacNasc').value,
        telefone: document.getElementById('pacTel').value,
        email: document.getElementById('pacEmail').value,
        endereco: document.getElementById('pacEnd').value,
        psicologa_responsavel_id: document.getElementById('pacPsicologa').value || null,
        status: document.getElementById('pacStatus').value || 'Ativo',
        lgpd_aceite: document.getElementById('pacLgpd').checked
    };

    if (!id && document.getElementById('pacComPacote').checked) {
        paciente.pacote = lerCamposPacote('pacPct');
        if (!validarCamposPacote(paciente.pacote)) return;
    }
    
    if (idade < 18) {
        paciente.responsavel_nome = document.getElementById('respNome').value;
        paciente.responsavel_telefone = document.getElementById('respTel').value;
    } else {
        paciente.emergencia_nome = document.getElementById('emergNome').value;
        paciente.emergencia_telefone = document.getElementById('emergTel').value;
        paciente.emergencia_parentesco = document.getElementById('emergParentesco').value;
        paciente.emergencia_info_adicionais = document.getElementById('emergInfoAdicionais').value;
    }
    
    const success = await salvarPaciente(paciente);
    if (success) {
        renderPacientes();
        atualizarSelectPacientes();
        fecharModalPaciente();
        if (paciente.pacote?.lancar_financeiro && paciente.pacote.valor_total > 0) carregarFinanceiro();
        if (paciente.pacote?.agendar) {
            informarSessoesGeradas(success.sessoes_geradas, success.sessoes_erro);
            await carregarAtendimentos();
            renderAgenda();
        }
        // Abre a visão geral do paciente salvo
        const alvo = id || success.id || dados.pacientes.reduce((m, x) => (parseInt(x.id, 10) > parseInt(m, 10) ? x.id : m), '0');
        if (alvo && alvo !== '0') selecionarPacienteLista(alvo);
    }
});

