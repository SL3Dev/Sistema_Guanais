/**
 * importar-exportar.js - Importação/exportação Excel e log de auditoria
 * Espaço Guanais - Sistema de Gestão Clínica
 * Scripts clássicos carregados em ordem pelo index.html (escopo global compartilhado).
 */

// ====================== EXPORTAR / IMPORTAR ======================
async function exportarExcel() {
    const senhaConfirmacao = prompt('Confirme sua senha para GERAR BACKUP:');
    if (!senhaConfirmacao) {
        mostrarToast('Operação cancelada: senha obrigatória.', 'warning');
        return;
    }

    try {
        await apiRequest('auditoria_backup.php', 'POST', {
            acao: 'backup',
            senha: senhaConfirmacao,
            arquivo: null,
            detalhes: { origem: 'config_dados' }
        }, true);
    } catch (error) {
        mostrarToast('Senha inválida ou sem permissão para backup', 'danger');
        return;
    }

    if (typeof XLSX === 'undefined') {
        mostrarToast('Erro ao exportar: Biblioteca XLSX não encontrada', 'danger');
        return;
    }
    
    // Criar um novo workbook
    let wb = XLSX.utils.book_new();
    
    // 1. Aba de Atendimentos/Agenda
    if (dados.atendimentos && dados.atendimentos.length) {
        let agendaData = dados.atendimentos.map(a => ({
            'ID': a.id_atendimento,
            'Paciente ID': a.paciente_id,
            'Paciente': a.paciente_nome,
            'Data': a.data_atendimento,
            'Tipo Pacote': a.tipo_pacote,
            'Início Pacote': a.data_inicio_pacote,
            'Status': a.status,
            'Unidade': a.unidade,
            'Observação': a.observacoes || ''
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(planificarLinhas(agendaData)), 'Agenda');
    }
    
    // 2. Aba de Pacientes
    if (dados.pacientes && dados.pacientes.length) {
        let pacientesData = dados.pacientes.map(p => ({
            'ID': p.id,
            'Nome': p.nome,
            'CPF': p.cpf || '',
            'Nascimento': p.data_nascimento,
            'Telefone': p.telefone,
            'Email': p.email || '',
            'Endereço': p.endereco || '',
            'Responsável': p.responsavel_nome || '',
            'Tel Responsável': p.responsavel_telefone || '',
            'Ativo': p.ativo ? 'Sim' : 'Não'
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(planificarLinhas(pacientesData)), 'Pacientes');
    }
    
    // 3. Aba Financeiro
    if (dados.financeiro && dados.financeiro.length) {
        let financeiroData = dados.financeiro.map(f => ({
            'ID': f.id,
            'Paciente ID': f.paciente_id,
            'Paciente': f.paciente_nome,
            'Clínica': f.clinica,
            'Tipo Pacote': f.tipo_pacote || '',
            'Início Pacote': f.data_inicio_pacote || '',
            'Data': f.data,
            'Valor Bruto': parseFloat(f.valor) || 0,
            'Forma Pagamento': f.forma_pagamento,
            'NF Emitida': f.nf_emitida == 1 ? 'Sim' : 'Não',
            'Observação': f.observacoes || ''
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(planificarLinhas(financeiroData)), 'Financeiro');
    }
    
    // 4. Aba Despesas
    if (dados.despesas && dados.despesas.length) {
        let despesasData = dados.despesas.map(d => ({
            'ID': d.id,
            'Descrição': d.descricao,
            'Categoria': d.categoria,
            'Valor Total': parseFloat(d.valor_total) || 0,
            'Num Parcelas': d.num_parcelas,
            'Parcelas Pagas': d.parcelas_pagas,
            'Dia Vencimento': d.dia_vencimento || '',
            'Data Início': d.data_inicio || ''
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(planificarLinhas(despesasData)), 'Despesas');
    }
    
    // Gerar o arquivo
    const dataHora = new Date().toISOString().replace(/T/, '_').replace(/:/g, '-').slice(0, 19);
    XLSX.writeFile(wb, `Backup_Espaco_Guanais_${dataHora}.xlsx`);
    
    mostrarToast('Backup exportado com sucesso');
    carregarAuditoriaBackup();
}

// Funções de Normalização para Importação
function normalizarClinica(valor) {
    if (!valor) return 'ANIMO';
    const v = valor.toString().toUpperCase().trim();
    if (v.includes('ANIMO')) return 'ANIMO';
    if (v.includes('GUANAIS')) return 'ESPAÇO GUANAIS';
    return 'ANIMO';
}

function normalizarFormaPagamento(valor) {
    if (!valor) return 'Pix';
    const v = valor.toString().toLowerCase().trim();
    if (v.includes('pix')) return 'Pix';
    if (v.includes('dinheiro')) return 'Dinheiro';
    if (v.includes('crédito') || v.includes('credito')) return 'Cartão Crédito';
    if (v.includes('débito') || v.includes('debito')) return 'Cartão Débito';
    return 'Pix';
}

function normalizarStatusAtendimento(valor) {
    if (!valor) return 'Confirmado';
    const v = valor.toString().toLowerCase().trim();
    if (v.includes('confirmado')) return 'Confirmado';
    if (v.includes('falta')) return 'Falta';
    if (v.includes('reagendado')) return 'Reagendado';
    if (v.includes('cancelad')) return 'Cancelado';
    if (v.includes('agendado')) return 'Agendado';
    if (v.includes('exceção') || v.includes('excecao')) return 'Exceção Justificada';
    return 'Confirmado';
}

// Função para importar dados e salvar no banco de dados
async function importarExcel(event, restaurar) {
    let file = event.target.files[0];
    if (!file) return;

    const senhaConfirmacao = prompt('Confirme sua senha para IMPORTAR BACKUP:');
    if (!senhaConfirmacao) {
        mostrarToast('Operação cancelada: senha obrigatória.', 'warning');
        event.target.value = '';
        return;
    }

    try {
        await apiRequest('auditoria_backup.php', 'POST', {
            acao: 'importacao',
            senha: senhaConfirmacao,
            arquivo: file.name,
            detalhes: { restaurar: !!restaurar }
        }, true);
    } catch (error) {
        mostrarToast('Senha inválida ou sem permissão para importação', 'danger');
        event.target.value = '';
        return;
    }

    if (restaurar && !confirm('Restaurar apagará dados atuais. Continuar?')) return;
    
    let reader = new FileReader();
    reader.onload = async function(e) {
        let wb = XLSX.read(e.target.result, { type: 'array' });
        let novosPacientes = [], novosAtendimentos = [], novosFinanceiro = [], novosDespesas = [];
        
        const pacientesIncompletos = [];

        wb.SheetNames.forEach(nome => {
            let sheet = wb.Sheets[nome];
            let data = XLSX.utils.sheet_to_json(sheet);
            
            if (nome.toLowerCase().includes('paciente')) {
                novosPacientes = data.map((p, idx) => {
                    const nascimento = converterDataBR(p['Nascimento'] || p['data_nascimento'] || p['data_nasc'] || '');
                    const nomePac = p['Nome'] || p['nome'] || `Paciente sem nome #${idx + 1}`;
                    if (!nascimento) {
                        pacientesIncompletos.push(`${nomePac} (linha ${idx + 2} da planilha)`);
                    }

                    return {
                        id: null,
                        nome: nomePac,
                        cpf: p['CPF'] || p['cpf'] || '',
                        data_nascimento: nascimento,
                        telefone: p['Telefone'] || p['telefone'] || '',
                        email: p['Email'] || p['email'] || '',
                        endereco: p['Endereço'] || p['endereco'] || '',
                        ativo: true
                    };
                });
            }
            else if (nome.toLowerCase().includes('agenda')) {
                novosAtendimentos = data.map(a => ({
                    id_atendimento: a['ID'] || a['id'] || gerarId('A'),
                    paciente_id: a['Paciente ID'] || a['paciente_id'] || '',
                    paciente_nome: a['Paciente'] || a['paciente_nome'] || '',
                    data_atendimento: converterDataBR(a['Data'] || a['data_atendimento'] || ''),
                    tipo_pacote: a['Tipo Pacote'] || a['tipo_pacote'] || 'Avulso',
                    data_inicio_pacote: converterDataBR(a['Início Pacote'] || a['data_inicio_pacote'] || a['Data'] || ''),
                    status: normalizarStatusAtendimento(a['Status'] || a['status']),
                    unidade: normalizarClinica(a['Unidade'] || a['unidade']),
                    observacoes: a['Observação'] || a['observacoes'] || ''
                }));
            }
            else if (nome.toLowerCase().includes('financeiro')) {
                novosFinanceiro = data.map(f => ({
                    paciente_id: f['Paciente ID'] || f['paciente_id'] || '',
                    paciente_nome: f['Paciente'] || f['paciente_nome'] || '',
                    clinica: normalizarClinica(f['Clínica'] || f['clinica']),
                    tipo_pacote: f['Tipo Pacote'] || f['tipo_pacote'] || '',
                    data: converterDataBR(f['Data'] || f['data'] || ''),
                    valor: parseFloat(f['Valor Bruto'] || f['valor'] || f['Valor'] || 0),
                    forma_pagamento: normalizarFormaPagamento(f['Forma Pagamento'] || f['forma_pagamento']),
                    nf_emitida: (f['NF Emitida'] === 'Sim' || f['nf_emitida'] == 1) ? 1 : 0,
                    observacoes: f['Observação'] || f['observacoes'] || '',
                    data_inicio_pacote: converterDataBR(f['Início Pacote'] || f['data_inicio_pacote'] || f['Data'] || '')
                }));
            }
            // ... resto igual ...
            else if (nome.toLowerCase().includes('despesa')) {
                novosDespesas = data.map(d => ({
                    id: 'desp_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
                    descricao: d['Descrição'] || d['descricao'] || '',
                    categoria: d['Categoria'] || d['categoria'] || 'Fixa',
                    valor_total: parseFloat(d['Valor Total'] || d['valor_total'] || 0),
                    num_parcelas: parseInt(d['Num Parcelas'] || d['num_parcelas'] || 1),
                    parcelas_pagas: parseInt(d['Parcelas Pagas'] || d['parcelas_pagas'] || 0),
                    dia_vencimento: parseInt(d['Dia Vencimento'] || d['dia_vencimento'] || null),
                    data_inicio: converterDataBR(d['Data Início'] || d['data_inicio'] || '')
                }));
            }
        });
        
        try {
            let errosImportacao = [];
            if (pacientesIncompletos.length > 0) {
                mostrarToast(`Atenção: ${pacientesIncompletos.length} paciente(s) sem data de nascimento. Verifique o log.`, 'warning');
                console.warn('Pacientes com dados incompletos (data de nascimento ausente):', pacientesIncompletos);
                alert('Foram encontrados pacientes sem data de nascimento na importação.\n\nConfira o console (F12) para detalhes e corrija a planilha.');
            }

            // 1. Criar Mapa de Pacientes (Nome -> ID)
            const pacienteMapa = new Map();
            
            // Salvar pacientes no banco
            for (const paciente of novosPacientes) {
                if (!paciente.data_nascimento) {
                    continue;
                }
                try {
                    const result = await apiRequest('pacientes.php', 'POST', paciente, true);
                    if (result.success) {
                        pacienteMapa.set(paciente.nome, result.data.id);
                    }
                } catch (err) {
                    // Se falhar (ex: CPF duplicado), não derrubar toda importação
                    if (String(err.message || '').includes('já cadastrado')) {
                        pacienteMapa.set(paciente.nome, paciente.id || null);
                    } else {
                        errosImportacao.push(`Paciente ${paciente.nome}: ${err.message || 'erro desconhecido'}`);
                    }
                }
            }
            
            // 2. Corrigir IDs nos Atendimentos e Salvar
            for (const atendimento of novosAtendimentos) {
                if (!atendimento.paciente_id && pacienteMapa.has(atendimento.paciente_nome)) {
                    atendimento.paciente_id = pacienteMapa.get(atendimento.paciente_nome);
                }
                if (atendimento.paciente_id) {
                    try {
                        await apiRequest('atendimentos.php', 'POST', atendimento, true);
                    } catch (err) {
                        const msg = String(err.message || '');
                        if (!msg.includes('já cadastrado') && !msg.includes('duplicado')) {
                            errosImportacao.push(`Atendimento ${atendimento.paciente_nome || atendimento.paciente_id}: ${err.message || 'erro desconhecido'}`);
                        }
                    }
                }
            }
            
            // 3. Corrigir IDs no Financeiro e Salvar
            for (const lancamento of novosFinanceiro) {
                if (!lancamento.paciente_id && pacienteMapa.has(lancamento.paciente_nome)) {
                    lancamento.paciente_id = pacienteMapa.get(lancamento.paciente_nome);
                }
                if (lancamento.paciente_id) {
                    try {
                        await apiRequest('financeiro.php', 'POST', lancamento, true);
                    } catch (err) {
                        const msg = String(err.message || '');
                        if (!msg.includes('já cadastrado') && !msg.includes('duplicado')) {
                            errosImportacao.push(`Financeiro ${lancamento.paciente_nome || lancamento.paciente_id}: ${err.message || 'erro desconhecido'}`);
                        }
                    }
                }
            }
            
            // 4. Salvar despesas
            for (const despesa of novosDespesas) {
                try {
                    await apiRequest('despesas.php', 'POST', despesa, true);
                } catch (err) {
                    const msg = String(err.message || '');
                    if (!msg.includes('já cadastrado') && !msg.includes('duplicado')) {
                        errosImportacao.push(`Despesa ${despesa.descricao || ''}: ${err.message || 'erro desconhecido'}`);
                    }
                }
            }
            
            // Recarregar todos os dados
            await inicializarSistema();
            
            const totalRegistros = novosPacientes.length + novosAtendimentos.length + novosFinanceiro.length + novosDespesas.length;
            if (errosImportacao.length > 0) {
                console.warn('Erros na importação:', errosImportacao);
                mostrarToast(`Importação concluída com alertas (${errosImportacao.length} erro(s)). Veja o console (F12).`, 'warning');
            } else {
                mostrarToast(`Importação concluída com ${totalRegistros} registros salvos no banco de dados`);
            }
            carregarAuditoriaBackup();
        } catch (error) {
            console.error('Erro na importação:', error);
            mostrarToast('Erro ao importar dados: ' + error.message, 'danger');
        }
    };
    reader.readAsArrayBuffer(file);
    event.target.value = '';
}

async function carregarAuditoriaBackup() {
    const totalEl = document.getElementById('auditoriaImportacoesHoje');
    const usuariosEl = document.getElementById('auditoriaUsuariosHoje');
    const tbody = document.getElementById('auditoriaBackupTbody');
    if (!totalEl || !usuariosEl || !tbody) return;

    try {
        const result = await apiRequest('auditoria_backup.php', 'GET', null, true);
        const data = result.data || {};
        totalEl.textContent = data.importacoes_hoje || 0;
        usuariosEl.textContent = (data.usuarios_importacao_hoje || []).join(', ') || 'Nenhum';

        const logs = Array.isArray(data.logs_hoje) ? data.logs_hoje : [];
        if (!logs.length) {
            tbody.innerHTML = '<tr><td colspan="4" class="text-muted text-center">Sem registros hoje</td></tr>';
            return;
        }

        tbody.innerHTML = logs.map(l => {
            const horario = (l.criado_em || '').split(' ')[1] || '';
            const acao = l.acao === 'importacao' ? 'Importação' : 'Backup';
            return `<tr>
                <td>${horario}</td>
                <td>${escaparHtml(l.usuario_nome || '')}</td>
                <td>${acao}</td>
                <td>${l.arquivo || '-'}</td>
            </tr>`;
        }).join('');
    } catch (error) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-muted text-center">Não foi possível carregar auditoria</td></tr>';
    }
}

// ====================== LOG DE AUDITORIA (admin) ======================
let auditLogPaginaAtual = 1;

function badgeClasseAcaoAuditoria(acao) {
    if (acao === 'criar') return 'badge-success';
    if (acao === 'excluir') return 'badge-danger';
    if (acao === 'visualizar') return 'badge-info';
    return 'badge-warning'; // editar
}

async function carregarLogAuditoria(pagina = 1, append = false) {
    const tbody = document.getElementById('auditLogTbody');
    const totalEl = document.getElementById('auditLogTotal');
    const btnMais = document.getElementById('auditLogCarregarMais');
    if (!tbody) return;

    const params = new URLSearchParams();
    const modulo = document.getElementById('auditModulo')?.value || '';
    const acao = document.getElementById('auditAcao')?.value || '';
    const busca = document.getElementById('auditBusca')?.value || '';
    const dataInicio = document.getElementById('auditDataInicio')?.value || '';
    const dataFim = document.getElementById('auditDataFim')?.value || '';

    if (modulo) params.set('modulo', modulo);
    if (acao) params.set('acao', acao);
    if (busca) params.set('busca', busca);
    if (dataInicio) params.set('data_inicio', dataInicio);
    if (dataFim) params.set('data_fim', dataFim);
    params.set('pagina', pagina);

    try {
        const result = await apiRequest(`log_auditoria.php?${params.toString()}`, 'GET', null, true);
        const data = result.data || {};
        const logs = Array.isArray(data.logs) ? data.logs : [];
        auditLogPaginaAtual = pagina;

        const linhas = logs.map(l => `
            <tr>
                <td>${(l.criado_em || '').replace('T', ' ')}</td>
                <td><div class="tabela-paciente-cell">${avatarChip(l.usuario_nome)}<span>${escaparHtml(l.usuario_nome || '')}</span></div></td>
                <td>${l.modulo || ''}</td>
                <td><span class="badge-custom ${badgeClasseAcaoAuditoria(l.acao)}">${l.acao || ''}</span></td>
                <td>${l.registro_descricao || l.registro_id || '-'}</td>
            </tr>`).join('');

        if (append) {
            tbody.insertAdjacentHTML('beforeend', linhas || '');
        } else {
            tbody.innerHTML = linhas || '<tr><td colspan="5" class="text-center py-3 text-muted">Nenhum evento encontrado</td></tr>';
        }

        const totalCarregado = append ? tbody.querySelectorAll('tr').length : logs.length;
        if (totalEl) totalEl.textContent = `${totalCarregado} de ${data.total ?? 0} eventos`;

        if (btnMais) {
            const temMais = (data.total ?? 0) > (pagina * (data.por_pagina || 50));
            btnMais.classList.toggle('d-none', !temMais);
        }
    } catch (error) {
        if (!append) {
            tbody.innerHTML = '<tr><td colspan="5" class="text-center py-3 text-muted">Não foi possível carregar o log de auditoria</td></tr>';
        }
    }
}

function converterDataBR(data) {
    if (!data) return '';
    if (typeof data === 'number' && !Number.isNaN(data)) {
        // Serial de data do Excel
        const excelEpoch = new Date(Date.UTC(1899, 11, 30));
        const dt = new Date(excelEpoch.getTime() + Math.round(data) * 86400000);
        const y = dt.getUTCFullYear();
        const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
        const d = String(dt.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    if (data.includes('-') && data.split('-')[0].length === 4) return data;
    if (data.includes('/')) {
        let partes = data.split('/');
        if (partes.length === 3) {
            return `${partes[2]}-${partes[1]}-${partes[0]}`;
        }
    }
    return data;
}

