/**
 * Módulo de Escalas Clínicas Padronizadas (PHQ-9 e GAD-7)
 * Permite aplicar questionários, visualizar scores e acompanhar evolução temporal.
 */

// Definições das escalas
const ESCALAS_CLINICAS = {
    'PHQ-9': {
        nome: 'PHQ-9 — Questionário de Saúde do Paciente',
        descricao: 'Avalia a severidade dos sintomas depressivos nas últimas 2 semanas.',
        perguntas: [
            'Pouco interesse ou prazer em fazer as coisas',
            'Sentir-se desanimado(a), deprimido(a) ou sem esperança',
            'Dificuldade para pegar no sono, manter o sono ou dormir demais',
            'Sentir-se cansado(a) ou com pouca energia',
            'Falta de apetite ou comer demais',
            'Sentir-se mal consigo mesmo(a), achar que é um fracasso ou ter decepcionado a família',
            'Dificuldade para se concentrar (ler jornal, ver televisão)',
            'Mover-se ou falar tão devagar que outras pessoas perceberam? Ou o contrário — estar tão agitado(a) que não consegue ficar parado(a)',
            'Pensamentos de que estaria melhor morto(a) ou de se machucar'
        ],
        opcoes: [
            { valor: 0, texto: 'Nenhum dia' },
            { valor: 1, texto: 'Vários dias' },
            { valor: 2, texto: 'Mais da metade dos dias' },
            { valor: 3, texto: 'Quase todos os dias' }
        ],
        cortes: [
            { max: 4, label: 'Mínima', cor: '#28a745', bg: 'rgba(40,167,69,0.1)' },
            { max: 9, label: 'Leve', cor: '#ffc107', bg: 'rgba(255,193,7,0.1)' },
            { max: 14, label: 'Moderada', cor: '#fd7e14', bg: 'rgba(253,126,20,0.1)' },
            { max: 19, label: 'Moderadamente grave', cor: '#dc3545', bg: 'rgba(220,53,69,0.1)' },
            { max: 27, label: 'Grave', cor: '#721c24', bg: 'rgba(114,28,36,0.1)' }
        ]
    },
    'GAD-7': {
        nome: 'GAD-7 — Transtorno de Ansiedade Generalizada',
        descricao: 'Avalia a severidade dos sintomas de ansiedade nas últimas 2 semanas.',
        perguntas: [
            'Sentir-se nervoso(a), ansioso(a) ou no limite',
            'Não conseguir parar de se preocupar ou controlar a preocupação',
            'Preocupar-se demais com coisas diferentes',
            'Dificuldade para relaxar',
            'Estar tão inquieto(a) que é difícil ficar sentado(a)',
            'Ficar facilmente irritado(a) ou aborrecido(a)',
            'Sentir medo como se algo terrível fosse acontecer'
        ],
        opcoes: [
            { valor: 0, texto: 'Nenhum dia' },
            { valor: 1, texto: 'Vários dias' },
            { valor: 2, texto: 'Mais da metade dos dias' },
            { valor: 3, texto: 'Quase todos os dias' }
        ],
        cortes: [
            { max: 4, label: 'Mínima', cor: '#28a745', bg: 'rgba(40,167,69,0.1)' },
            { max: 9, label: 'Leve', cor: '#ffc107', bg: 'rgba(255,193,7,0.1)' },
            { max: 14, label: 'Moderada', cor: '#fd7e14', bg: 'rgba(253,126,20,0.1)' },
            { max: 21, label: 'Grave', cor: '#dc3545', bg: 'rgba(220,53,69,0.1)' }
        ]
    }
};

let graficoEscalaHistorico = null;

/**
 * Renderiza o formulário de aplicação de escala
 */
function renderizarFormularioEscala(tipo, pacienteId, pacienteNome) {
    const escala = ESCALAS_CLINICAS[tipo];
    if (!escala) return '';

    let html = `
        <div class="card card-modern p-3 mb-3">
            <h5 class="mb-1"><i class="ph ph-clipboard-text me-2"></i>${escaparHtml(escala.nome)}</h5>
            <p class="text-muted small mb-3">${escaparHtml(escala.descricao)}</p>
            <p class="small mb-3">Paciente: <strong>${escaparHtml(pacienteNome || '')}</strong></p>
            <form id="formEscala_${tipo}">
                <input type="hidden" name="paciente_id" value="${escaparHtml(String(pacienteId))}">
                <input type="hidden" name="tipo_escala" value="${tipo}">`;

    escala.perguntas.forEach((pergunta, idx) => {
        html += `
                <div class="mb-3 escala-item" data-idx="${idx}">
                    <label class="form-label fw-semibold small">${idx + 1}. ${escaparHtml(pergunta)}</label>
                    <div class="d-flex flex-wrap gap-2">`;
        escala.opcoes.forEach(op => {
            html += `
                        <div class="form-check form-check-inline escala-opcao">
                            <input class="form-check-input" type="radio"
                                   name="resposta_${idx}" id="resp_${tipo}_${idx}_${op.valor}"
                                   value="${op.valor}" onchange="atualizarScorePreview('${tipo}')">
                            <label class="form-check-label small" for="resp_${tipo}_${idx}_${op.valor}">
                                ${op.valor} — ${escaparHtml(op.texto)}
                            </label>
                        </div>`;
        });
        html += `
                    </div>
                </div>`;
    });

    html += `
                <div class="mt-3">
                    <label class="form-label small">Observações (opcional)</label>
                    <textarea class="form-control" name="observacoes" rows="2" maxlength="500"></textarea>
                </div>
                <div class="alert alert-info mt-3 d-flex justify-content-between align-items-center" id="scorePreview_${tipo}">
                    <span>Score parcial: <strong id="scoreValor_${tipo}">—</strong></span>
                    <span class="badge" id="scoreSeveridade_${tipo}" style="display:none"></span>
                </div>
                <div class="d-flex gap-2 mt-3">
                    <button type="submit" class="btn btn-verde btn-sm">
                        <i class="ph ph-check me-1"></i>Registrar Aplicação
                    </button>
                    <button type="button" class="btn btn-outline-secondary btn-sm" onclick="fecharFormularioEscala()">
                        Cancelar
                    </button>
                </div>
            </form>
        </div>`;

    return html;
}

/**
 * Atualiza o preview do score enquanto o usuário responde
 */
function atualizarScorePreview(tipo) {
    const escala = ESCALAS_CLINICAS[tipo];
    if (!escala) return;

    let total = 0;
    let respondidas = 0;

    escala.perguntas.forEach((_, idx) => {
        const selecionado = document.querySelector(`input[name="resposta_${idx}"]:checked`);
        if (selecionado) {
            total += parseInt(selecionado.value);
            respondidas++;
        }
    });

    const elValor = document.getElementById(`scoreValor_${tipo}`);
    const elSev = document.getElementById(`scoreSeveridade_${tipo}`);

    if (respondidas > 0) {
        elValor.textContent = `${total} (${respondidas}/${escala.perguntas.length})`;
        // Preview da severidade baseado no score parcial projetado
        const corte = escala.cortes.find(c => total <= c.max);
        if (corte && respondidas === escala.perguntas.length) {
            elSev.style.display = 'inline-block';
            elSev.textContent = corte.label;
            elSev.style.backgroundColor = corte.bg;
            elSev.style.color = corte.cor;
        } else {
            elSev.style.display = 'none';
        }
    } else {
        elValor.textContent = '—';
        elSev.style.display = 'none';
    }
}

/**
 * Submete o formulário de escala
 */
async function submeterEscala(tipo) {
    const escala = ESCALAS_CLINICAS[tipo];
    if (!escala) return;

    const respostas = [];
    for (let i = 0; i < escala.perguntas.length; i++) {
        const sel = document.querySelector(`input[name="resposta_${i}"]:checked`);
        if (!sel) {
            mostrarToast(`Responda a questão ${i + 1} antes de registrar.`, 'warning');
            return;
        }
        respostas.push(parseInt(sel.value));
    }

    const pacienteId = document.querySelector(`#formEscala_${tipo} input[name="paciente_id"]`)?.value;
    const observacoes = document.querySelector(`#formEscala_${tipo} textarea[name="observacoes"]`)?.value || '';

    try {
        const result = await apiRequest('escalas.php', 'POST', {
            paciente_id: pacienteId,
            tipo_escala: tipo,
            respostas: respostas,
            observacoes: observacoes
        });

        mostrarToast(`${tipo} registrado! Score: ${result.data.score_total} (${result.data.severidade})`, 'success');
        fecharFormularioEscala();
        carregarHistoricoEscalas(pacienteId);
    } catch (error) {
        // Erro já tratado pelo apiRequest
    }
}

/**
 * Carrega e exibe o histórico de aplicações de escalas
 */
async function carregarHistoricoEscalas(pacienteId) {
    const container = document.getElementById('historicoEscalasContainer');
    if (!container) return;

    try {
        const result = await apiRequest(`escalas.php?paciente_id=${encodeURIComponent(pacienteId)}`, 'GET');
        const escalas = result.data || [];

        if (escalas.length === 0) {
            container.innerHTML = '<p class="text-muted small text-center py-3">Nenhuma escala aplicada ainda.</p>';
            return;
        }

        let html = '<div class="table-responsive"><table class="table table-sm table-hover">';
        html += '<thead><tr><th>Data</th><th>Escala</th><th>Score</th><th>Severidade</th><th>Aplicador</th></tr></thead><tbody>';

        escalas.forEach(e => {
            const corteDef = ESCALAS_CLINICAS[e.tipo_escala]?.cortes?.find(c => c.label === e.severidade);
            const corBadge = corteDef ? corteDef.cor : '#6c757d';
            const bgBadge = corteDef ? corteDef.bg : 'rgba(108,117,125,0.1)';

            html += `<tr>
                <td class="small">${formatarDataBR(e.aplicado_em)}</td>
                <td><span class="badge bg-secondary">${escaparHtml(e.tipo_escala)}</span></td>
                <td class="fw-bold">${e.score_total}</td>
                <td><span class="badge" style="background:${bgBadge};color:${corBadge}">${escaparHtml(e.severidade)}</span></td>
                <td class="small text-muted">${escaparHtml(e.aplicado_por_nome || '')}</td>
            </tr>`;
        });

        html += '</tbody></table></div>';
        container.innerHTML = html;

        // Renderizar gráfico de evolução
        renderizarGraficoEvolucaoEscalas(escalas);

    } catch (error) {
        container.innerHTML = '<p class="text-danger small text-center py-3">Erro ao carregar histórico.</p>';
    }
}

/**
 * Renderiza gráfico de linha mostrando evolução dos scores
 */
function renderizarGraficoEvolucaoEscalas(escalas) {
    const canvas = document.getElementById('graficoEvolucaoEscalas');
    if (!canvas) return;

    // Destruir gráfico anterior se existir
    if (graficoEscalaHistorico) {
        graficoEscalaHistorico.destroy();
        graficoEscalaHistorico = null;
    }

    // Separar por tipo e ordenar cronologicamente (mais antigo primeiro)
    const phq9 = escalas.filter(e => e.tipo_escala === 'PHQ-9').reverse();
    const gad7 = escalas.filter(e => e.tipo_escala === 'GAD-7').reverse();

    if (phq9.length === 0 && gad7.length === 0) return;

    // Construir labels de datas únicas
    const todasDatas = [...new Set([...phq9.map(e => e.aplicado_em), ...gad7.map(e => e.aplicado_em)])].sort();
    const labels = todasDatas.map(d => formatarDataBR(d));

    const datasets = [];

    if (phq9.length > 0) {
        datasets.push({
            label: 'PHQ-9',
            data: todasDatas.map(d => {
                const item = phq9.find(e => e.aplicado_em === d);
                return item ? item.score_total : null;
            }),
            borderColor: '#0d6efd',
            backgroundColor: 'rgba(13,110,253,0.1)',
            tension: 0.3,
            spanGaps: true
        });
    }

    if (gad7.length > 0) {
        datasets.push({
            label: 'GAD-7',
            data: todasDatas.map(d => {
                const item = gad7.find(e => e.aplicado_em === d);
                return item ? item.score_total : null;
            }),
            borderColor: '#dc3545',
            backgroundColor: 'rgba(220,53,69,0.1)',
            tension: 0.3,
            spanGaps: true
        });
    }

    const ctx = canvas.getContext('2d');
    graficoEscalaHistorico = new Chart(ctx, {
        type: 'line',
        data: { labels, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: prefereReduzirMovimento() ? false : { duration: 800, easing: 'easeOutQuart' },
            plugins: {
                legend: { position: 'top' },
                tooltip: { mode: 'index', intersect: false }
            },
            scales: {
                y: { beginAtZero: true, max: 27, title: { display: true, text: 'Score' } }
            }
        }
    });
}

/**
 * Abre formulário de nova escala
 */
function abrirNovaEscala(tipo) {
    // Navegar para aba de prontuário se não estiver lá
    const abaProntuario = document.querySelector('[data-tab="prontuario"]');
    if (abaProntuario && !abaProntuario.classList.contains('active')) {
        new bootstrap.Tab(abaProntuario).show();
    }

    const container = document.getElementById('formularioEscalaContainer');
    if (!container) return;

    // Obter paciente atual do prontuário
    const pacienteId = document.getElementById('prontuarioPacienteId')?.value;
    const pacienteNome = document.getElementById('prontuarioPacienteNome')?.textContent || '';

    if (!pacienteId) {
        mostrarToast('Selecione um paciente no prontuário antes de aplicar uma escala.', 'warning');
        return;
    }

    container.innerHTML = renderizarFormularioEscala(tipo, pacienteId, pacienteNome);

    // Bind do submit
    const form = document.getElementById(`formEscala_${tipo}`);
    if (form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            submeterEscala(tipo);
        });
    }

    // Scroll até o formulário
    container.scrollIntoView({ behavior: prefereReduzirMovimento() ? 'auto' : 'smooth', block: 'start' });
}

/**
 * Fecha o formulário de escala
 */
function fecharFormularioEscala() {
    const container = document.getElementById('formularioEscalaContainer');
    if (container) container.innerHTML = '';
}

/**
 * Formata data ISO para formato BR
 */
function formatarDataBR(dataISO) {
    if (!dataISO) return '';
    const d = new Date(dataISO);
    if (isNaN(d.getTime())) return dataISO.substring(0, 10).split('-').reverse().join('/');
    return d.toLocaleDateString('pt-BR');
}