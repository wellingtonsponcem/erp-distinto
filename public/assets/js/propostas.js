/**
 * Lógica da Apresentação de Propostas
 */
document.addEventListener('DOMContentLoaded', function () {
    const btn = document.getElementById('btn-approve');
    const sections = document.querySelectorAll('.proposal-page');
    const wrapper = document.querySelector('.proposal-wrapper');

    // 1. Intersection Observer para Animações de Slide
    const observerOptions = {
        threshold: 0.5 // Ativa quando 50% da seção estiver visível (ideal para scroll snap)
    };

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('is-visible');
                entry.target.classList.remove('is-leaving');

                // Toggle on-dark class based on section type
                if (entry.target.classList.contains('dark-page')) {
                    document.body.classList.add('on-dark');
                } else {
                    document.body.classList.remove('on-dark');
                }

                // Toggle scrolled class for HUD logo switch (based on first slide)
                if (entry.target === sections[0]) {
                    document.body.classList.remove('scrolled');
                } else {
                    document.body.classList.add('scrolled');
                }

                // Toggle show-etapas-title class - Lógica Agressiva
                if (entry.target.classList.contains('is-etapas')) {
                    document.body.classList.add('show-etapas-title');
                } else {
                    document.body.classList.remove('show-etapas-title');
                }
            } else {
                // Ao sair da seção
                entry.target.classList.remove('is-visible');
                
                // Se saiu para cima (scroll down), marca como leaving
                if (entry.boundingClientRect.top < 0) {
                    entry.target.classList.add('is-leaving');
                } else {
                    entry.target.classList.remove('is-leaving');
                }
            }
        });
    }, observerOptions);

    sections.forEach(section => observer.observe(section));

    // 2. Lógica do Botão Flutuante (Exclusiva por Scroll)
    const weddingContainer = document.querySelector('.wedding-proposal');

    let scrollTimeout;
    function showButton() {
        if (!btn) return;
        
        const scrollTop = window.pageYOffset || 
                          (weddingContainer ? weddingContainer.scrollTop : 0) || 
                          wrapper.scrollTop || 
                          document.documentElement.scrollTop;

        if (scrollTop > 150) {
            btn.classList.add('show');
            
            clearTimeout(scrollTimeout);
            scrollTimeout = setTimeout(() => {
                btn.classList.remove('show');
            }, 2000); // Some após 2 segundos de inatividade
        } else {
            btn.classList.remove('show');
        }
    }

    if (btn) {
        window.addEventListener('scroll', showButton, { passive: true });
        wrapper.addEventListener('scroll', showButton, { passive: true });
        if (weddingContainer) {
            weddingContainer.addEventListener('scroll', showButton, { passive: true });
        }
        showButton();
    }
});

// 3. Funções de Exportação PDF (Globais para evitar erros de onclick)
window.showExportModal = function() {
    const modal = document.getElementById('export-modal');
    if (modal) modal.style.display = 'flex';
};

window.hideExportModal = function() {
    const modal = document.getElementById('export-modal');
    if (modal) modal.style.display = 'none';
};

window.exportPDFLegacyPrintDisabled = function(orientation) {
    window.hideExportModal();
    
    // 1. Cria ou atualiza o estilo dinâmico para a orientação
    let style = document.getElementById('print-orientation-style');
    if (!style) {
        style = document.createElement('style');
        style.id = 'print-orientation-style';
        document.head.appendChild(style);
    }
    
    // Força a orientação no @page
    style.innerHTML = `
        @media print {
            @page { 
                size: ${orientation === 'horizontal' ? 'A4 landscape' : 'A4 portrait'}; 
                margin: 0 !important; 
            }
        }
    `;
    
    // 2. Adiciona as classes de estado para o CSS agir
    document.body.classList.add('exporting-pdf', orientation === 'horizontal' ? 'export-horizontal' : 'export-vertical');
    
    // Garante que todas as páginas estejam visíveis (remove delay de animação)
    document.querySelectorAll('.proposal-page').forEach(p => p.classList.add('is-visible'));

    // 3. Dispara a impressão nativa
    // Pequeno delay para o navegador processar as novas regras de CSS
    setTimeout(() => {
        console.warn('Exportação por impressão nativa desativada. Use html2pdf.');
        
        // 4. Limpeza após fechar a janela de impressão
        document.body.classList.remove('exporting-pdf', 'export-horizontal', 'export-vertical');
    }, 500);
};

// Bibliotecas de PDF (~1 MB) só são baixadas quando alguém exporta, não na abertura da proposta.
const PDF_LIB = {
    html2canvas: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
    jspdf: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    html2pdf: 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js',
};
const scriptsCarregando = {};
function carregarScript(src) {
    if (!scriptsCarregando[src]) {
        scriptsCarregando[src] = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.async = false;
            script.onload = resolve;
            script.onerror = () => {
                delete scriptsCarregando[src];
                script.remove();
                reject(new Error('Falha ao carregar ' + src));
            };
            document.head.appendChild(script);
        });
    }
    return scriptsCarregando[src];
}
// Exportação por canvas: devolve o construtor do jsPDF, ou null se as bibliotecas não carregarem.
async function carregarJsPdfECanvas() {
    try {
        await Promise.all([carregarScript(PDF_LIB.html2canvas), carregarScript(PDF_LIB.jspdf)]);
    } catch (e) {
        return null;
    }
    const JsPDF = window.jspdf?.jsPDF || window.jsPDF;
    return typeof html2canvas === 'undefined' ? null : JsPDF || null;
}

window.exportCurrentProposalPDFHtml2pdf = async function() {
    window.hideExportModal();

    await carregarScript(PDF_LIB.html2pdf).catch(() => {});
    if (typeof html2pdf === 'undefined') {
        alert('Não foi possível carregar a exportação de PDF. Verifique a internet e tente novamente.');
        return;
    }

    const source = document.querySelector('.proposal-wrapper');
    if (!source) {
        alert('Conteúdo da proposta não encontrado.');
        return;
    }

    const trigger = document.querySelector('.btn-export-top');
    const originalTriggerHTML = trigger ? trigger.innerHTML : '';
    if (trigger) {
        trigger.innerHTML = '<span>Gerando...</span>';
        trigger.disabled = true;
    }

    const stage = document.createElement('div');
    stage.className = 'pdf-export-stage';
    const clone = source.cloneNode(true);
    prepararCloneParaPdf(clone);

    clone.querySelectorAll('script, .no-print, #slide-pacote, #plan-modal, .export-modal, .fixed-section-title').forEach(el => el.remove());
    const pages = Array.from(clone.querySelectorAll('.proposal-page, .slide'));
    pages.forEach((page, index) => {
        page.classList.add('is-visible', 'pdf-export-page');
        if (index < pages.length - 1) page.classList.add('pdf-export-break');
        page.classList.remove('is-leaving');
    });

    stage.appendChild(clone);
    document.body.appendChild(stage);
    document.body.classList.add('exporting-pdf-html2pdf');

    await new Promise(resolve => setTimeout(resolve, 400));

    const filenameBase = (document.title || 'proposta-comercial')
        .replace(/[\\/:*?"<>|]+/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 90) || 'proposta-comercial';

    const options = {
        margin: 0,
        filename: `${filenameBase}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: {
            scale: 2,
            useCORS: true,
            allowTaint: false,
            letterRendering: true,
            backgroundColor: '#ffffff',
            windowWidth: 1600,
            windowHeight: 1131,
            scrollX: 0,
            scrollY: 0
        },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape', compress: true },
        pagebreak: { mode: ['css', 'legacy'], after: '.pdf-export-break' }
    };

    try {
        await html2pdf().set(options).from(clone).save();
    } catch (error) {
        console.error('Erro ao exportar PDF:', error);
        alert('Não foi possível exportar o PDF. Verifique as imagens da proposta e tente novamente.');
    } finally {
        document.body.classList.remove('exporting-pdf-html2pdf');
        stage.remove();
        if (trigger) {
            trigger.innerHTML = originalTriggerHTML;
            trigger.disabled = false;
            if (window.lucide) lucide.createIcons();
        }
    }
};

window.exportCurrentProposalPDF = window.exportCurrentProposalPDFHtml2pdf;

/**
 * As fotos da proposta usam loading="lazy" (velocidade no celular). Antes de exportar o PDF,
 * força o carregamento de todas e espera terminarem (máx. 20 s) para nenhuma sair em branco.
 */
async function carregarTodasImagens(raiz) {
    const imgs = Array.from((raiz || document).querySelectorAll('img'));
    imgs.forEach(img => { img.loading = 'eager'; });
    const pendentes = imgs.filter(img => !img.complete).map(img => new Promise(ok => {
        img.addEventListener('load', ok, { once: true });
        img.addEventListener('error', ok, { once: true });
    }));
    await Promise.race([Promise.all(pendentes), new Promise(ok => setTimeout(ok, 20000))]);
}

/** Clone usado no PDF: fotos sem lazy-load e textos animados já visíveis. */
function prepararCloneParaPdf(clone) {
    clone.querySelectorAll('img').forEach(img => { img.loading = 'eager'; });
    clone.querySelectorAll('.reveal-item').forEach(el => el.classList.add('active'));
}

window.exportPDF = async function() {
    await carregarTodasImagens(document.querySelector('.proposal-wrapper'));
    if (!window.PROPOSTA_SLUG) {
        return window.exportCurrentProposalPDF();
    }

    try {
        const response = await fetch(`/api/pdf-templates/data.php?slug=${encodeURIComponent(window.PROPOSTA_SLUG)}`);
        const payload = await response.json();
        if (payload.template?.config?.pages?.length) {
            return exportPdfTemplate(payload.template.config, payload.values || {});
        }
    } catch (error) {
        console.warn('Template PDF indisponível, usando exportação da proposta web.', error);
    }

    return window.exportCurrentProposalPDF();
};

function googleFontUrlForPdfTemplate(fonts) {
    const families = [...new Set((fonts || []).filter(Boolean))]
        .map(font => 'family=' + encodeURIComponent(font).replace(/%20/g, '+') + ':wght@400;500;600;700;800;900')
        .join('&');
    return families ? 'https://fonts.googleapis.com/css2?' + families + '&display=swap' : '';
}

async function loadGoogleFontsForPdfTemplate(config) {
    const fonts = [];
    (config.pages || []).forEach(page => {
        (page.fields || []).forEach(field => {
            if (field.font) fonts.push(field.font);
        });
    });

    const url = googleFontUrlForPdfTemplate(fonts);
    if (!url) return;

    const id = 'pdf-template-google-fonts';
    let link = document.getElementById(id);
    if (!link) {
        link = document.createElement('link');
        link.id = id;
        link.rel = 'stylesheet';
        document.head.appendChild(link);
    }
    link.href = url;

    if (document.fonts?.ready) {
        await document.fonts.ready;
    } else {
        await new Promise(resolve => setTimeout(resolve, 500));
    }
}

async function exportPdfTemplate(config, values) {
    window.hideExportModal();

    const JsPDF = await carregarJsPdfECanvas();
    if (!JsPDF) {
        alert('Bibliotecas de exportação PDF não carregadas. Verifique a internet e tente novamente.');
        return;
    }

    const trigger = document.querySelector('.btn-export-top');
    const originalTriggerHTML = trigger ? trigger.innerHTML : '';
    if (trigger) {
        trigger.innerHTML = '<span>Gerando...</span>';
        trigger.disabled = true;
    }

    await loadGoogleFontsForPdfTemplate(config);

    const stage = document.createElement('div');
    stage.className = 'pdf-export-stage pdf-template-export';

    const renderSinglePage = (page, currentPlan = null) => {
        const pageEl = document.createElement('section');
        pageEl.className = 'pdf-export-page';
        pageEl.style.position = 'relative';
        pageEl.style.width = '160mm';
        pageEl.style.height = '90mm';
        pageEl.style.overflow = 'hidden';
        pageEl.style.background = '#fff';

        const img = document.createElement('img');
        img.src = page.image;
        img.crossOrigin = 'anonymous';
        img.style.position = 'absolute';
        img.style.inset = '0';
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = 'contain';
        pageEl.appendChild(img);

        (page.fields || []).forEach(field => {
            const esc = (value) => String(value || '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
            let rawText = field.text || '';
            if (!rawText) {
                if (currentPlan && currentPlan[field.key] !== undefined) {
                    rawText = currentPlan[field.key];
                } else {
                    rawText = values[field.key] || '';
                }
            }

            let element;
            if (field.key === 'pacote_foto') {
                element = document.createElement('img');
                element.src = rawText;
                element.crossOrigin = 'anonymous';
                element.style.objectFit = 'cover';
            } else {
                element = document.createElement('div');
                const safeText = esc(rawText)
                    .replace(/&lt;b&gt;/g, '<b>')
                    .replace(/&lt;\/b&gt;/g, '</b>')
                    .replace(/&lt;strong&gt;/g, '<strong>')
                    .replace(/&lt;\/strong&gt;/g, '</strong>')
                    .replace(/\n/g, '<br>');
                element.innerHTML = safeText;
            }

            element.style.position = 'absolute';
            element.style.left = `${field.x || 0}%`;
            element.style.top = `${field.y || 0}%`;
            element.style.width = `${field.w || 20}%`;
            element.style.height = `${field.h || 8}%`;
            element.style.fontFamily = field.font || 'Arial, sans-serif';
            element.style.fontSize = `${(field.size || 18) * 0.63}px`;
            element.style.textTransform = field.transform || 'none';
            
            element.style.color = field.color || '#111';
            element.style.fontWeight = field.weight || '400';
            element.style.textAlign = field.align || 'left';
            element.style.lineHeight = field.lineHeight || 1.25;
            element.style.whiteSpace = 'pre-wrap';
            element.style.overflow = 'hidden';
            
            // Alinhamento vertical flexbox
            element.style.display = 'flex';
            element.style.flexDirection = 'column';
            element.style.justifyContent = field.valign || 'flex-start';
            
            pageEl.appendChild(element);
        });

        stage.appendChild(pageEl);
    };

    const packagePages = (config.pages || []).filter(p => p.is_pacote);
    const countPkgPages = packagePages.length;
    let pkgCounter = 0;

    (config.pages || []).forEach(page => {
        if (page.is_pacote && values.planos && values.planos.length > 0) {
            if (page.plano_id) {
                const plano = values.planos.find(p => p.id === page.plano_id);
                if (plano) {
                    renderSinglePage(page, plano);
                }
            } else {
                if (countPkgPages > 1) {
                    const plano = values.planos[pkgCounter] || null;
                    if (plano) {
                        renderSinglePage(page, plano);
                    }
                    pkgCounter++;
                } else {
                    values.planos.forEach(plano => {
                        renderSinglePage(page, plano);
                    });
                }
            }
        } else {
            renderSinglePage(page);
        }
    });

    document.body.appendChild(stage);
    await new Promise(resolve => setTimeout(resolve, 500));

    const pages = Array.from(stage.querySelectorAll('.pdf-export-page'));
    const pdf = new JsPDF({ orientation: 'landscape', unit: 'mm', format: [160, 90], compress: true });
    const filenameBase = (document.title || 'proposta-comercial').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 90);

    try {
        for (let index = 0; index < pages.length; index += 1) {
            const canvas = await html2canvas(pages[index], {
                scale: 2,
                useCORS: true,
                allowTaint: false,
                backgroundColor: '#ffffff',
                width: pages[index].offsetWidth,
                height: pages[index].offsetHeight,
                windowWidth: pages[index].offsetWidth,
                windowHeight: pages[index].offsetHeight,
                scrollX: 0,
                scrollY: 0
            });
            if (index > 0) pdf.addPage([160, 90], 'landscape');
            pdf.addImage(canvas.toDataURL('image/jpeg', 0.98), 'JPEG', 0, 0, 160, 90, undefined, 'FAST');
        }
        pdf.save(`${filenameBase}.pdf`);
    } catch (error) {
        console.error('Erro ao exportar template PDF:', error);
        alert('Não foi possível gerar o PDF pelo template.');
    } finally {
        stage.remove();
        if (trigger) {
            trigger.innerHTML = originalTriggerHTML;
            trigger.disabled = false;
            if (window.lucide) lucide.createIcons();
        }
    }
}

window.exportCurrentProposalPDF = async function() {
    window.hideExportModal();

    const JsPDF = await carregarJsPdfECanvas();
    if (!JsPDF) {
        alert('Bibliotecas de exportação PDF não carregadas. Verifique a internet e tente novamente.');
        return;
    }

    const source = document.querySelector('.proposal-wrapper');
    if (!source) {
        alert('Conteúdo da proposta não encontrado.');
        return;
    }

    const trigger = document.querySelector('.btn-export-top');
    const originalTriggerHTML = trigger ? trigger.innerHTML : '';
    if (trigger) {
        trigger.innerHTML = '<span>Gerando...</span>';
        trigger.disabled = true;
    }

    const stage = document.createElement('div');
    stage.className = 'pdf-export-stage';
    const clone = source.cloneNode(true);
    prepararCloneParaPdf(clone);
    clone.querySelectorAll('script, .no-print, #slide-pacote, #plan-modal, .export-modal, .fixed-section-title').forEach(el => el.remove());

    const pages = Array.from(clone.querySelectorAll('.proposal-page, .slide'));
    pages.forEach(page => {
        page.classList.add('is-visible', 'pdf-export-page');
        page.classList.remove('is-leaving');
    });

    stage.appendChild(clone);
    document.body.appendChild(stage);
    document.body.classList.add('exporting-pdf-html2pdf');

    await new Promise(resolve => setTimeout(resolve, 600));

    const filenameBase = (document.title || 'proposta-comercial')
        .replace(/[\\/:*?"<>|]+/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 90) || 'proposta-comercial';

    const pdf = new JsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
        compress: true
    });

    try {
        for (let index = 0; index < pages.length; index += 1) {
            const canvas = await html2canvas(pages[index], {
                scale: 2,
                useCORS: true,
                allowTaint: false,
                letterRendering: true,
                backgroundColor: '#ffffff',
                width: pages[index].offsetWidth,
                height: pages[index].offsetHeight,
                scrollX: 0,
                scrollY: 0,
                windowWidth: pages[index].offsetWidth,
                windowHeight: pages[index].offsetHeight
            });

            if (index > 0) {
                pdf.addPage('a4', 'landscape');
            }

            const image = canvas.toDataURL('image/jpeg', 0.98);
            pdf.addImage(image, 'JPEG', 0, 0, 297, 210, undefined, 'FAST');
        }

        pdf.save(`${filenameBase}.pdf`);
    } catch (error) {
        console.error('Erro ao exportar PDF:', error);
        alert('Não foi possível exportar o PDF. Verifique as imagens da proposta e tente novamente.');
    } finally {
        document.body.classList.remove('exporting-pdf-html2pdf');
        stage.remove();
        if (trigger) {
            trigger.innerHTML = originalTriggerHTML;
            trigger.disabled = false;
            if (window.lucide) lucide.createIcons();
        }
    }
};
