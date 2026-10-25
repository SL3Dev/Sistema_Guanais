/**
 * relatorios.js - Relatórios e prontuário
 * Espaço Guanais - Sistema de Gestão Clínica
 * Scripts clássicos carregados em ordem pelo index.html (escopo global compartilhado).
 */

// ====================== RELATÓRIOS ======================
async function carregarRelatorioAtendimentos() {
    try {
        const mes = document.getElementById('relatorioMes')?.value || '';
        const pacienteId = document.getElementById('relatorioPaciente')?.value || '';
        
        const params = new URLSearchParams();
        if (mes) params.append('mes', mes);
        if (pacienteId) params.append('paciente_id', pacienteId);
        
        const response = await fetch(`api/atendimentos.php?${params}`);
        const data = await response.json();
        
        if (data.success && data.data) {
            const atendimentos = data.data.atendimentos || [];
            const resumo = data.data.resumo || { total_atendimentos: 0, total_faltas: 0 };
            const tbody = document.querySelector('#relatorioAtendimentosTable tbody');
            if (tbody) {
                if (atendimentos.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="7" class="text-center py-3 text-muted">Nenhum atendimento encontrado</td></tr>';
                } else {
                    tbody.innerHTML = '';
                    atendimentos.forEach(atendimento => {
                        const tr = document.createElement('tr');
                        tr.innerHTML = `
                            <td>${escaparHtml(atendimento.paciente_nome)}</td>
                            <td>${formataDataBR(atendimento.data_atendimento)}</td>
                            <td>${atendimento.tipo_pacote}</td>
                            <td>${formataDataBR(atendimento.data_inicio_pacote)}</td>
                            <td>${escaparHtml(atendimento.status)}</td>
                            <td>${atendimento.unidade}</td>
                            <td>${atendimento.observacoes || '-'}</td>
                        `;
                        tbody.appendChild(tr);
                    });
                }
            }
            
            const totalEl = document.getElementById('totalAtendimentos');
            const faltasEl = document.getElementById('totalFaltas');
            if (totalEl) totalEl.textContent = resumo.total_atendimentos || 0;
            if (faltasEl) faltasEl.textContent = resumo.total_faltas || 0;
        }
    } catch (error) {
        console.error('Erro ao carregar relatório de atendimentos:', error);
    }
}

async function carregarRelatorioFinanceiro() {
    try {
        const mes = document.getElementById('relatorioMesFinanceiro')?.value || document.getElementById('relatorioMes')?.value || '';
        const clinica = document.getElementById('relatorioClinica')?.value || '';
        
        let url = 'api/financeiro.php?';
        if (mes) url += 'mes=' + encodeURIComponent(mes) + '&';
        if (clinica) url += 'clinica=' + encodeURIComponent(clinica);
        
        const response = await fetch(url);
        const data = await response.json();
        
        if (data.success && data.data) {
            const lancamentos = data.data.lancamentos || [];
            const resumo = data.data.resumo || null;
            
            const tbody = document.querySelector('#relatorioFinanceiroTable tbody');
            if (tbody) {
                if (lancamentos.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="9" class="text-center py-3 text-muted">Nenhum lançamento encontrado</td></tr>';
                } else {
                    tbody.innerHTML = '';
                    lancamentos.forEach(lancamento => {
                        const tr = document.createElement('tr');
                        tr.innerHTML = `
                            <td>${escaparHtml(lancamento.paciente_nome || '')}</td>
                            <td>${lancamento.data || ''}</td>
                            <td>${lancamento.clinica || ''}</td>
                            <td>${lancamento.tipo_pacote || '-'}</td>
                            <td>R$ ${(parseFloat(lancamento.valor) || 0).toFixed(2)}</td>
                            <td>R$ ${(parseFloat(lancamento.despesa_automatica) || 0).toFixed(2)}</td>
                            <td>R$ ${(parseFloat(lancamento.receita_disponivel) || 0).toFixed(2)}</td>
                            <td>${lancamento.forma_pagamento || ''}</td>
                            <td>${lancamento.nf_emitida == 1 || lancamento.nf_emitida === true ? 'Sim' : 'Não'}</td>
                        `;
                        tbody.appendChild(tr);
                    });
                }
            }
            
            const totalBrutoEl = document.getElementById('relatorioTotalBruto');
            const totalDespesasEl = document.getElementById('relatorioTotalDespesas');
            const totalDisponivelEl = document.getElementById('relatorioTotalDisponivel');
            
            if (resumo) {
                if (totalBrutoEl) totalBrutoEl.textContent = `R$ ${(resumo.total_bruto || 0).toFixed(2)}`;
                if (totalDespesasEl) totalDespesasEl.textContent = `R$ ${(resumo.custo || 0).toFixed(2)}`;
                if (totalDisponivelEl) totalDisponivelEl.textContent = `R$ ${(resumo.liquido || 0).toFixed(2)}`;
            }
        }
    } catch (error) {
        console.error('Erro ao carregar relatório financeiro:', error);
    }
}

async function carregarRelatorioPacientes() {
    try {
        const response = await fetch('api/pacientes.php');
        const data = await response.json();
        
        if (data.success) {
            const tbody = document.querySelector('#relatorioPacientesTable tbody');
            if (tbody) {
                if (data.data.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="5" class="text-center py-3 text-muted">Nenhum paciente encontrado</td></tr>';
                } else {
                    tbody.innerHTML = '';
                    data.data.forEach(paciente => {
                        const tr = document.createElement('tr');
                        tr.innerHTML = `
                            <td>${paciente.id}</td>
                            <td>${escaparHtml(paciente.nome)}</td>
                            <td>${escaparHtml(paciente.telefone)}</td>
                            <td>${escaparHtml(paciente.email || '-')}</td>
                            <td>${paciente.ativo ? 'Ativo' : 'Inativo'}</td>
                        `;
                        tbody.appendChild(tr);
                    });
                }
            }
        }
    } catch (error) {
        console.error('Erro ao carregar relatório de pacientes:', error);
    }
}

async function gerarRelatorios() {
    if (document.getElementById('relatorioTipo')?.value === 'repasse') {
        await carregarRepasse();
        return;
    }
    await carregarRelatorioAtendimentos();
    await carregarRelatorioFinanceiro();
    await carregarRelatorioPacientes();
    mostrarToast('Relatórios gerados com sucesso');
}

// ---------- Repasse por psicóloga ----------
let repasseAtual = null;

async function carregarRepasse() {
    const mes = document.getElementById('relatorioMes')?.value || hojeISO().slice(0, 7);
    const pctEl = document.getElementById('repassePercentual');
    const pct = Math.max(0, Math.min(100, parseFloat(pctEl.value) || 0));
    try { localStorage.setItem('guanais_repasse_pct', String(pct)); } catch (e) { /* sem storage */ }
    const faltas = document.getElementById('repasseFaltas').checked ? 1 : 0;
    const tbody = document.getElementById('repasseTbody');
    tbody.innerHTML = '<tr><td colspan="7" class="text-center py-3">Calculando...</td></tr>';
    try {
        const result = await apiRequest(`indicadores.php?tipo=repasse&mes=${mes}&percentual=${pct}&incluir_faltas=${faltas}`);
        repasseAtual = result.data;
        const r = result.data;
        const linhas = r.psicologas.map(g => `<tr>
            <td>${escaparHtml(g.psicologa_nome)}${g.sem_valor ? `<small class="d-block text-warning">${escaparHtml(String(g.sem_valor))} sessão(ões) sem pacote com valor</small>` : ''}</td>
            <td class="text-center">${g.pacientes}</td>
            <td class="text-center">${g.realizadas}</td>
            <td class="text-center">${g.faltas}</td>
            <td class="text-end">${moedaBR(g.valor_bruto)}</td>
            <td class="text-end fw-semibold">${moedaBR(g.repasse)}</td>
            <td class="text-end">${moedaBR(g.clinica)}</td>
        </tr>`).join('');
        const t = r.totais;
        tbody.innerHTML = linhas
            ? linhas + `<tr class="fw-bold"><td>Total</td><td></td><td class="text-center">${t.realizadas}</td><td class="text-center">${t.faltas}</td>
                <td class="text-end">${moedaBR(t.valor_bruto)}</td><td class="text-end">${moedaBR(t.repasse)}</td><td class="text-end">${moedaBR(t.valor_bruto - t.repasse)}</td></tr>`
            : `<tr><td colspan="7" class="text-center text-muted py-4">Nenhuma sessão realizada em ${mes.split('-').reverse().join('/')}</td></tr>`;
    } catch (e) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center text-danger py-3">Não foi possível calcular o repasse.</td></tr>';
    }
}

function exportarRepasseCSV() {
    if (!repasseAtual || !repasseAtual.psicologas.length) { mostrarToast('Gere o repasse antes de exportar', 'warning'); return; }
    const num = v => String(Number(v || 0).toFixed(2)).replace('.', ',');
    const cab = ['Psicóloga', 'Pacientes', 'Sessões realizadas', 'Faltas', 'Valor das sessões', `Repasse (${repasseAtual.percentual}%)`, 'Clínica'];
    const linhas = repasseAtual.psicologas.map(g => [textoPlano(g.psicologa_nome), g.pacientes, g.realizadas, g.faltas, num(g.valor_bruto), num(g.repasse), num(g.clinica)]);
    const csv = '﻿' + [cab, ...linhas].map(l => l.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    link.download = `repasse_${repasseAtual.mes}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
}

document.addEventListener('DOMContentLoaded', () => {
    try {
        const salvo = localStorage.getItem('guanais_repasse_pct');
        if (salvo !== null && document.getElementById('repassePercentual')) document.getElementById('repassePercentual').value = salvo;
    } catch (e) { /* sem storage */ }
});

async function renderProntuarioLista() {
    const normalizar = (txt) => (txt || '')
        .toString()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

    const termo = normalizar(document.getElementById('prontuarioBusca')?.value || '');
    const timelineEl = document.getElementById('prontuarioTimeline');
    if (!timelineEl) return;

    const podeVerProntuario = usuarioLogado?.tipo === 'psicologa' || usuarioLogado?.tipo === 'admin';
    if (!podeVerProntuario) {
        timelineEl.innerHTML = '<div class="timeline-empty">Somente a psicóloga vinculada pode acessar prontuário.</div>';
        return;
    }

    if (!dados.pacientes || dados.pacientes.length === 0) {
        await carregarPacientes();
    }
    if (!dados.atendimentos || dados.atendimentos.length === 0) {
        await carregarAtendimentos();
    }

    const pacientePorId = new Map((dados.pacientes || []).map(p => [String(p.id).trim(), p]));

    const itens = [...dados.atendimentos]
        .filter(a => {
            if (!podeAcessarProntuarioDoAtendimento(a)) return false;

            const paciente = pacientePorId.get(String(a.paciente_id).trim()) || {};
            const nome = normalizar(a.paciente_nome || paciente.nome || '');
            const pacienteId = normalizar(a.paciente_id || '');
            const atendimentoId = normalizar(a.id_atendimento || '');
            const cpf = normalizar(paciente.cpf || '');
            const telefone = normalizar(paciente.telefone || '');
            if (!termo) return true;
            return nome.includes(termo)
                || pacienteId.includes(termo)
                || atendimentoId.includes(termo)
                || cpf.includes(termo)
                || telefone.includes(termo);
        })
        .sort((a, b) => new Date(formataDataISO(b.data_atendimento)) - new Date(formataDataISO(a.data_atendimento)));

    const selecionadoId = document.getElementById('prontuarioAtendimentoId')?.value || '';

    timelineEl.innerHTML = itens.map(a => {
        const cor = corEventoAgendaPorStatus(a.status);
        const selecionado = String(a.id_atendimento) === String(selecionadoId) ? ' is-selected' : '';
        return `
        <div class="timeline-item${selecionado}" style="--tl-dot:${cor.bg}" onclick="carregarProntuarioNoModulo('${a.id_atendimento}')">
            <div class="tl-data">${a.data_atendimento || ''}</div>
            <div class="tl-meta">
                <span class="tl-nome">${escaparHtml(a.paciente_nome || '')}</span>
                <span class="badge-custom ${badgeClassePorStatus(a.status)}">${a.status || '-'}</span>
            </div>
        </div>`;
    }).join('') || '<div class="timeline-empty">Nenhum atendimento encontrado.</div>';
}

async function irParaProntuarioPaciente(pacienteId, pacienteNome = '') {
    irParaAba('prontuario');

    const campoBusca = document.getElementById('prontuarioBusca');
    if (campoBusca) {
        campoBusca.value = pacienteId || pacienteNome || '';
    }

    await renderProntuarioLista();

    const atendimentosPaciente = (dados.atendimentos || [])
        .filter(a => String(a.paciente_id).trim() === String(pacienteId).trim())
        .sort((a, b) => new Date(formataDataISO(b.data_atendimento)) - new Date(formataDataISO(a.data_atendimento)));

    if (atendimentosPaciente.length > 0) {
        await carregarProntuarioNoModulo(atendimentosPaciente[0].id_atendimento);
    } else {
        mostrarToast('Paciente sem sessões registradas para prontuário', 'warning');
    }
}

async function carregarProntuarioNoModulo(id) {
    try {
        irParaAba('prontuario');
        const result = await apiRequest(`atendimentos.php?id=${id}`);
        if (!result.success) return;

        const aten = result.data.atendimento;
        document.getElementById('prontuarioAtendimentoId').value = id;
        document.getElementById('prontuarioPaciente').value = textoPlano(aten.paciente_nome);
        document.getElementById('prontuarioData').value = aten.data_atendimento || '';
        document.getElementById('prontuarioEvolucao').value = textoPlano(aten.evolucao);
        renderProntuarioLista();
    } catch (error) {
        console.error(error);
    }
}

function aplicarFiltroTipoRelatorio() {
    const tipo = document.getElementById('relatorioTipo')?.value || 'todos';

    const blocoAtend = document.getElementById('blocoRelAtendimentos');
    const blocoFin = document.getElementById('blocoRelFinanceiro');
    const blocoPac = document.getElementById('blocoRelPacientes');

    const visivel = (bloco, ok) => {
        if (!bloco) return;
        bloco.style.display = ok ? '' : 'none';
    };

    visivel(blocoAtend, tipo === 'todos' || tipo === 'atendimentos');
    visivel(blocoFin, tipo === 'todos' || tipo === 'financeiro');
    visivel(blocoPac, tipo === 'todos' || tipo === 'pacientes');
    visivel(document.getElementById('blocoRelRepasse'), tipo === 'repasse');
    if (tipo === 'repasse') carregarRepasse();
}

function exportarRelatorioExcel() {
    const tipo = document.getElementById('relatorioTipo')?.value || 'todos';
    const wb = XLSX.utils.book_new();

    if (tipo === 'todos' || tipo === 'atendimentos') {
        const dadosAt = dados.atendimentos.map(a => ({
            ID: a.id_atendimento,
            Paciente: a.paciente_nome,
            Data: a.data_atendimento,
            Pacote: a.tipo_pacote,
            Status: a.status,
            Unidade: a.unidade
            // Evolução clínica não é exportada em massa (LGPD); consulte pelo prontuário
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(planificarLinhas(dadosAt)), 'Atendimentos');
    }

    if (tipo === 'todos' || tipo === 'financeiro') {
        const dadosFin = dados.financeiro.map(f => ({
            ID: f.id,
            Paciente: f.paciente_nome,
            Data: f.data,
            Clinica: f.clinica,
            Valor: f.valor,
            Despesa: f.despesa_automatica,
            Liquido: f.receita_disponivel,
            Forma: f.forma_pagamento
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(planificarLinhas(dadosFin)), 'Financeiro');
    }

    if (tipo === 'todos' || tipo === 'pacientes') {
        const dadosPac = dados.pacientes.map(p => ({
            ID: p.id,
            Nome: p.nome,
            Telefone: p.telefone,
            Email: p.email || '',
            Ativo: p.ativo ? 'Sim' : 'Não'
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(planificarLinhas(dadosPac)), 'Pacientes');
    }

    if (!wb.SheetNames.length) {
        mostrarToast('Sem dados para exportar', 'warning');
        return;
    }

    const dataHora = new Date().toISOString().replace(/T/, '_').replace(/:/g, '-').slice(0, 19);
    XLSX.writeFile(wb, `Relatorios_${tipo}_${dataHora}.xlsx`);
    mostrarToast('Relatório em Excel exportado com sucesso');
}

async function salvarProntuarioModulo() {
    const id = document.getElementById('prontuarioAtendimentoId')?.value;
    if (!id) {
        mostrarToast('Selecione uma sessão para editar', 'warning');
        return;
    }

    await salvarEvolucaoProntuario(id);
}

function exportarRelatorioCSV() {
    exportarRelatorio('atendimentos');
    exportarRelatorio('financeiro');
    exportarRelatorio('pacientes');
}

// Exporta o relatório atual em PDF usando a função de impressão do navegador
// (sem depender de nenhuma biblioteca de PDF) - o cabeçalho/sidebar/filtros
// somem via CSS de impressão (.d-print-none), deixando só o conteúdo do relatório.
function exportarRelatorioPDF() {
    const dataGeracao = document.getElementById('printDataGeracao');
    if (dataGeracao) {
        dataGeracao.textContent = new Date().toLocaleString('pt-BR');
    }
    window.print();
}

function exportarRelatorio(tipo) {
    let dadosExport = [];
    let nomeArquivo = '';

    if (tipo === 'atendimentos') {
        dadosExport = dados.atendimentos.map(a => ({
            Paciente: a.paciente_nome,
            Data: a.data_atendimento,
            TipoPacote: a.tipo_pacote,
            Status: a.status,
            Unidade: a.unidade
        }));
        nomeArquivo = `relatorio_atendimentos_${hojeISO()}.csv`;
    } else if (tipo === 'financeiro') {
        dadosExport = dados.financeiro.map(f => ({
            Paciente: f.paciente_nome,
            Data: f.data,
            Clinica: f.clinica,
            Valor: f.valor,
            Despesa: f.despesa_automatica,
            Disponivel: f.receita_disponivel
        }));
        nomeArquivo = `relatorio_financeiro_${hojeISO()}.csv`;
    } else if (tipo === 'pacientes') {
        dadosExport = dados.pacientes.map(p => ({
            ID: p.id,
            Nome: p.nome,
            Telefone: p.telefone,
            Email: p.email,
            Ativo: p.ativo ? 'Sim' : 'Não'
        }));
        nomeArquivo = `relatorio_pacientes_${hojeISO()}.csv`;
    }

    if (dadosExport.length === 0) {
        mostrarToast('Não há dados para exportar', 'danger');
        return;
    }

    // Usar ponto e vírgula como delimitador e adicionar BOM para o Excel identificar como UTF-8
    const BOM = '\uFEFF';
    let csv = BOM + Object.keys(dadosExport[0]).join(';') + '\n';
    dadosExport.forEach(d => {
        csv += Object.values(d).map(v => {
            if (v === null || v === undefined) return '""';
            let str = textoPlano(v).replace(/"/g, '""'); // texto plano (sem &amp;) e aspas escapadas
            return `"${str}"`;
        }).join(';') + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', nomeArquivo);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    mostrarToast('Relatório exportado com sucesso');
}
