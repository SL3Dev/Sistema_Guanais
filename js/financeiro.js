/**
 * financeiro.js - Financeiro e despesas
 * Espaço Guanais - Sistema de Gestão Clínica
 * Scripts clássicos carregados em ordem pelo index.html (escopo global compartilhado).
 */

// ========== FINANCEIRO ==========
async function renderFinanceiro() {
    let mes = document.getElementById('finMesFiltro')?.value || hojeISO().slice(0, 7);
    let clinicaFiltro = document.getElementById('finClinicaFiltro')?.value || '';
    
    await carregarFinanceiro(mes, clinicaFiltro);
    
    let html = '';
    let totalBruto = 0;
    let totalCusto = 0;
    let totalLiquido = 0;
    
    const podeEditar = userHasPermission('financeiro', 'editar');
    const podeExcluir = userHasPermission('financeiro', 'excluir');

    dados.financeiro.forEach(f => {
        let valor = parseFloat(f.valor) || 0;
        let despesa = parseFloat(f.despesa_automatica) || (valor * 0.25);
        let liquido = parseFloat(f.receita_disponivel) || (valor * 0.75);
        let dataFormatada = f.data || '';
        
        totalBruto += valor;
        totalCusto += despesa;
        totalLiquido += liquido;
        
        html += `<tr>
            <td>${dataFormatada}</td>
            <td><div class="tabela-paciente-cell">${avatarChip(f.paciente_nome)}<span>${escaparHtml(f.paciente_nome || '')}</span></div></td>
            <td>${f.clinica || ''}</td>
            <td>R$ ${valor.toFixed(2)}</td>
            <td>R$ ${despesa.toFixed(2)}</td>
            <td>R$ ${liquido.toFixed(2)}</td>
            <td>${f.forma_pagamento || ''}</td>
            <td>${f.nf_emitida == 1 || f.nf_emitida === true ? 'Sim' : 'Não'}</td>
            <td class="text-center">
                ${podeEditar ? `<button class="btn btn-sm btn-outline" onclick="editarFinanceiro('${f.id}')" title="Editar"><i class="bi bi-pencil"></i></button>` : ''}
                ${podeExcluir ? `<button class="btn btn-sm btn-outline text-danger" onclick="excluirFinanceiro('${f.id}')" title="Excluir"><i class="bi bi-trash"></i></button>` : ''}
            </td>
        </tr>`;
    });
    
    document.getElementById('finTbody').innerHTML = html || '<tr><td colspan="9" class="text-center py-3 text-muted">Nenhum lançamento encontrado</td></tr>';
    
    // Atualizar Totais com dados da API
    const resumo = await carregarFinanceiro(mes, clinicaFiltro);
    if (resumo) {
        document.getElementById('finTotalBruto').innerHTML = `R$ ${resumo.total_bruto.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
        document.getElementById('finCusto').innerHTML = `R$ ${resumo.custo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
        document.getElementById('finLiquido').innerHTML = `R$ ${resumo.liquido.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
        
        const saldoRealEl = document.getElementById('finSaldoReal');
        if (saldoRealEl) {
            saldoRealEl.innerHTML = `R$ ${resumo.saldo_real.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
            saldoRealEl.className = resumo.saldo_real >= 0 ? 'fw-bold mb-0 text-white' : 'fw-bold mb-0 text-danger';
        }
    }
}

async function editarFinanceiro(id) {
    const lancamento = dados.financeiro.find(f => f.id === id);
    if (!lancamento) return;
    
    document.getElementById('finPaciente').value = lancamento.paciente_id || '';
    document.getElementById('finClinica').value = lancamento.clinica || 'ANIMO';
    document.getElementById('finTipoPacote').value = lancamento.tipo_pacote || '';
    document.getElementById('finDataInicio').value = lancamento.data_inicio_pacote || '';
    document.getElementById('finData').value = lancamento.data || '';
    document.getElementById('finValor').value = lancamento.valor || 0;
    document.getElementById('finForma').value = lancamento.forma_pagamento || 'Pix';
    document.getElementById('finNf').checked = lancamento.nf_emitida == 1 || lancamento.nf_emitida === true;
    
    document.getElementById('finEditId').value = id;
    
    const submitBtn = document.querySelector('#financeiroForm button[type="submit"]');
    submitBtn.innerHTML = '<i class="bi bi-pencil me-2"></i>Atualizar Recebimento';
    
    document.getElementById('financeiro').scrollIntoView({ behavior: 'smooth' });
    
    mostrarToast('Dados carregados para edição', 'info');
}

async function excluirFinanceiro(id) {
    if (confirm('Excluir lançamento?')) {
        const success = await excluirFinanceiroAPI(id);
        if (success) {
            renderFinanceiro();
        }
    }
}

document.getElementById('financeiroForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    let editId = document.getElementById('finEditId').value;
    let pacienteId = document.getElementById('finPaciente').value;
    let pacienteNome = document.getElementById('finPaciente').options[document.getElementById('finPaciente').selectedIndex]?.text || '';
    
    let lancamento = {
        paciente_id: pacienteId,
        paciente_nome: pacienteNome,
        clinica: document.getElementById('finClinica').value,
        tipo_pacote: document.getElementById('finTipoPacote').value,
        data_inicio_pacote: document.getElementById('finDataInicio').value,
        data: document.getElementById('finData').value,
        valor: parseFloat(document.getElementById('finValor').value),
        forma_pagamento: document.getElementById('finForma').value,
        nf_emitida: document.getElementById('finNf').checked
    };
    
    let success;
    if (editId) {
        lancamento.id = editId;
        success = await atualizarFinanceiro(lancamento);
        if (success) {
            document.getElementById('finEditId').value = '';
            const submitBtn = document.querySelector('#financeiroForm button[type="submit"]');
            submitBtn.innerHTML = '<i class="bi bi-check-circle me-2"></i>Registrar Recebimento';
        }
    } else {
        success = await salvarFinanceiro(lancamento);
    }
    
    if (success) {
        renderFinanceiro();
        e.target.reset();
        document.getElementById('finData').value = hojeISO();
    }
});

async function atualizarFinanceiro(lancamento) {
    try {
        const result = await apiRequest('financeiro.php', 'PUT', lancamento);
        if (result.success) {
            mostrarToast('Recebimento atualizado com sucesso');
            await carregarFinanceiro();
            return true;
        }
    } catch (error) {
        return false;
    }
}

// ========== DESPESAS ==========
function renderDespesas() {
    let html = '';
    
    const podeEditar = userHasPermission('despesas', 'editar');
    const podeExcluir = userHasPermission('despesas', 'excluir');

    dados.despesas.forEach(d => {
        let status = d.parcelas_pagas >= d.num_parcelas ? 'Paga' : (d.parcelas_pagas > 0 ? 'Parcial' : 'Pendente');
        let valor = d.valor_total || 0;
        let numParcelas = d.num_parcelas || 1;
        
        let badgeClass = status === 'Paga' ? 'badge-success' : (status === 'Parcial' ? 'badge-warning' : 'badge-danger');
        
        html += `<tr>
            <td>${escaparHtml(d.descricao || '')}</td>
            <td>${escaparHtml(d.categoria || '')}</td>
            <td>R$ ${valor.toFixed(2)}</td>
            <td>${d.parcelas_pagas}/${numParcelas}</td>
            <td><span class="badge-custom ${badgeClass}">${status}</span></td>
            <td class="text-center">
                ${podeEditar ? `
                    <button class="btn btn-sm btn-outline" onclick="editarDespesa('${d.id}')" title="Editar">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button class="btn btn-sm btn-outline" onclick="pagarParcela('${d.id}')" ${status === 'Paga' ? 'disabled' : ''} title="Pagar parcela">
                        <i class="bi bi-check2"></i>
                    </button>
                ` : ''}
                ${podeExcluir ? `
                    <button class="btn btn-sm btn-outline text-danger" onclick="excluirDespesa('${d.id}')" title="Excluir">
                        <i class="bi bi-trash"></i>
                    </button>
                ` : ''}
            </td>
        </tr>`;
    });
    document.getElementById('despesasTbody').innerHTML = html || '<tr><td colspan="6" class="text-center py-3 text-muted">Nenhuma despesa cadastrada</td></tr>';
}

async function editarDespesa(id) {
    const despesa = dados.despesas.find(d => d.id === id);
    if (!despesa) return;
    
    document.getElementById('despDesc').value = textoPlano(despesa.descricao);
    document.getElementById('despCat').value = despesa.categoria || 'Fixa';
    document.getElementById('despValor').value = despesa.valor_total || 0;
    document.getElementById('despParcelas').value = despesa.num_parcelas || 1;
    document.getElementById('despPagas').value = despesa.parcelas_pagas || 0;
    document.getElementById('despDiaVenc').value = despesa.dia_vencimento || '';
    document.getElementById('despDataInicio').value = despesa.data_inicio || '';
    
    document.getElementById('despesaEditId').value = id;
    
    const submitBtn = document.querySelector('#despesaForm button[type="submit"]');
    submitBtn.innerHTML = '<i class="bi bi-pencil me-2"></i>Atualizar Despesa';
    
    document.getElementById('despesas').scrollIntoView({ behavior: 'smooth' });
    
    mostrarToast('Dados carregados para edição', 'info');
}

async function pagarParcela(id) {
    const success = await pagarParcelaAPI(id);
    if (success) {
        renderDespesas();
    }
}

async function excluirDespesa(id) {
    if (confirm('Excluir despesa?')) {
        const success = await excluirDespesaAPI(id);
        if (success) {
            renderDespesas();
        }
    }
}

document.getElementById('despesaForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    let editId = document.getElementById('despesaEditId').value;
    
    let despesa = {
        descricao: document.getElementById('despDesc').value,
        categoria: document.getElementById('despCat').value,
        valor_total: parseFloat(document.getElementById('despValor').value),
        num_parcelas: parseInt(document.getElementById('despParcelas').value),
        parcelas_pagas: parseInt(document.getElementById('despPagas').value),
        dia_vencimento: parseInt(document.getElementById('despDiaVenc').value) || null,
        data_inicio: document.getElementById('despDataInicio').value || null
    };
    
    let success;
    if (editId) {
        despesa.id = editId;
        success = await atualizarDespesa(despesa);
        if (success) {
            document.getElementById('despesaEditId').value = '';
            const submitBtn = document.querySelector('#despesaForm button[type="submit"]');
            submitBtn.innerHTML = '<i class="bi bi-check-lg me-2"></i>Salvar Despesa';
        }
    } else {
        success = await salvarDespesa(despesa);
    }
    
    if (success) {
        renderDespesas();
        e.target.reset();
        document.getElementById('despParcelas').value = 1;
        document.getElementById('despPagas').value = 0;
    }
});

async function atualizarDespesa(despesa) {
    try {
        const result = await apiRequest('despesas.php', 'PUT', despesa);
        if (result.success) {
            mostrarToast('Despesa atualizada com sucesso');
            await carregarDespesas();
            return true;
        }
    } catch (error) {
        return false;
    }
}

