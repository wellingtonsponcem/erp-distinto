import { esc, sanitizar, jsonParaJs, obterBeneficiosTexto, pkgIdFromNome, pkgSuffix } from './wizard';

/**
 * Port de gerenciamento/proposta_nova.php — wizard "Nova Proposta".
 * Gera o HTML do formulário + scripts Alpine/DOM para renderização verbatim.
 */

export interface WizardNovaData {
  isModal: boolean;
  pastaId: string;
  clientes: { id: string; nome: string }[];
  oportunidades: { id: string; nome: string; cliente_id: string }[];
  clientesPorId: Record<string, string>;
  fornecedores: { id: string; nome: string; categoria: string }[];
  servicos: any[];
}

export interface WizardNovaOutput {
  title: string;
  style: string;
  html: string;
  scripts: string[];
}

function dataISO(diasOffset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + diasOffset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function buildNovaWizard(d: WizardNovaData): WizardNovaOutput {
  const { clientes, oportunidades, clientesPorId, fornecedores, servicos, isModal, pastaId } = d;

  const servicosJson = jsonParaJs(servicos);
  const weddingPackages = servicos.filter((s) => s.categoria === 'wedding' && s.tipo === 'plano');
  const weddingUpgrades = servicos.filter((s) => s.categoria === 'wedding' && s.tipo === 'servico');

  const heritagePkg = weddingPackages.find((s) => String(s.nome).toLowerCase().includes('heritage')) || null;
  const cinematicPkg = weddingPackages.find((s) => String(s.nome).toLowerCase().includes('cinematic')) || null;
  const essencialPkg = weddingPackages.find((s) => String(s.nome).toLowerCase().includes('essencial')) || null;

  const beneficiosH = obterBeneficiosTexto(heritagePkg);
  const beneficiosC = obterBeneficiosTexto(cinematicPkg);
  const beneficiosE = obterBeneficiosTexto(essencialPkg);
  const pacoteDadoAndamento = 'cinematic';

  const optionsClientes = clientes
    .map((c) => `<option value="${esc(c.id)}">${sanitizar(c.nome)}</option>`)
    .join('\n');

  const optionsOportunidades = oportunidades
    .map(
      (o) =>
        `<option value="${esc(o.id)}" data-cliente-id="${sanitizar(o.cliente_id ?? '')}">${sanitizar(
          o.nome + (o.cliente_id ? ' — ' + (clientesPorId[o.cliente_id] || 'Cliente') : '')
        )}</option>`
    )
    .join('\n');

  const optionsFornecedores = fornecedores
    .map((f) => `<option value="${esc(f.id)}">${sanitizar(f.nome)} (${sanitizar(f.categoria)})</option>`)
    .join('\n');

  const optionsServicos = servicos
    .map((s) => `<option value="${esc(s.id)}">${sanitizar(s.nome)}</option>`)
    .join('\n');

  // ----- Cards de pacotes de casamento (port do foreach $weddingPackages) -----
  const pkgCards = weddingPackages
    .map((pkg) => {
      const nome = String(pkg.nome || '');
      const suffix = pkgSuffix(nome);
      const flag = 'show' + suffix;
      const valVar = 'valor' + suffix;
      const baseVar = 'base' + suffix;
      const itensVar = 'itens' + suffix;
      const color = suffix === 'Heritage' ? 'amber-500' : suffix === 'Cinematic' ? 'blue-500' : 'zinc-400';
      const pkgId = pkgIdFromNome(nome);
      const cleanName = suffix.toLowerCase();
      const precoBase = Number(pkg.preco_venda ?? 0) || 0;

      const upgradesHtml = weddingUpgrades
        .map((upg) => {
          const upgId = upg.id;
          const upgNomeLower = String(upg.nome || '').toLowerCase();
          const isBoudoir = upgNomeLower.includes('boudoir');
          const isPrewedding =
            upgNomeLower.includes('pre-wedding') || upgNomeLower.includes('prewedding') || upgNomeLower.includes('wedding');
          let upgFlag: string;
          let upgName: string;
          if (isBoudoir) {
            upgFlag = 'includeBoudoir' + suffix;
            upgName = 'include_boudoir_' + pkgId;
          } else if (isPrewedding) {
            upgFlag = 'includePrewedding' + suffix;
            upgName = 'include_prewedding_' + pkgId;
          } else {
            upgFlag = `upgrades.${pkgId}['${upgId}']`;
            upgName = `upgrades[${pkgId}][${upgId}]`;
          }
          return `
                                    <label class="flex items-center justify-between p-4 rounded-2xl upgrade-card cursor-pointer">
                                        <div class="flex flex-col">
                                            <span class="text-[11px] font-bold text-zinc-100">${sanitizar(upg.nome)}</span>
                                            <span class="text-[9px] text-zinc-500">Incluir neste pacote</span>
                                        </div>
                                        <div class="switch">
                                            <input type="checkbox" name="${esc(upgName)}" x-model="${upgFlag}">
                                            <span class="slider"></span>
                                        </div>
                                    </label>`;
        })
        .join('\n');

      return `
                        <div class="card-plan p-5 rounded-2xl bg-zinc-50/30 border-zinc-100" :class="${flag} ? 'card-plan-active' : 'opacity-60'">
                            <div class="flex items-center justify-between mb-4">
                                <h4 class="text-xs font-bold text-zinc-900 uppercase tracking-widest flex items-center gap-2">
                                    <span class="w-2.5 h-2.5 rounded-full bg-${color} shadow-[0_0_8px_rgba(var(--${color}-rgb),0.5)]"></span> 
                                    ${sanitizar(pkg.nome)}
                                </h4>
                                <label class="flex items-center gap-3 cursor-pointer bg-white/5 px-4 py-2 rounded-full border border-white/10 hover:border-white/20 transition-all">
                                    <span class="text-[10px] font-black uppercase text-zinc-400 tracking-wider">Exibir na Proposta</span>
                                    <div class="switch">
                                        <input type="checkbox" name="show_${cleanName}" x-model="${flag}">
                                        <span class="slider"></span>
                                    </div>
                                </label>
                            </div>
                            <div class="grid grid-cols-1 md:grid-cols-4 gap-4" x-show="${flag}" x-collapse>
                                <div class="md:col-span-1">
                                    <label class="label-premium">Valor base (R$)</label>
                                    <input type="number" step="0.01" class="input font-bold text-zinc-900" x-model="${baseVar}" @input="recalcularPacote('${pkgId}')" placeholder="${precoBase.toFixed(2).replace('.', ',')}">
                                    <input type="hidden" name="valor_${cleanName}" :value="${valVar}">
                                    <p class="text-[10px] text-zinc-500 mt-1">Final: <span x-text="formatCurrency(${valVar})"></span></p>
                                </div>
                                <div class="md:col-span-3">
                                    <label class="label-premium">Itens inclusos</label>
                                    <textarea name="itens_${cleanName}" class="input text-xs leading-relaxed" x-model="${itensVar}" rows="2"></textarea>
                                </div>
                            </div>

                            <div class="mt-6 pt-4 border-t border-zinc-100/50" x-show="${flag}" x-collapse>
                                <div class="flex items-center justify-between mb-4">
                                    <p class="text-[10px] font-black text-zinc-400 uppercase tracking-widest">Itens editaveis do pacote</p>
                                    <button type="button" @click="adicionarItemPersonalizado('${pkgId}')" class="text-[10px] bg-white/10 text-white px-3 py-1.5 rounded-lg font-bold hover:bg-white/20 transition-all flex items-center gap-1">
                                        <i data-lucide="plus" class="w-3 h-3"></i> Adicionar item
                                    </button>
                                </div>
                                <template x-for="(item, idx) in itensPersonalizados.${pkgId}" :key="idx">
                                    <div class="grid grid-cols-1 md:grid-cols-12 gap-3 p-4 rounded-2xl upgrade-card mb-3">
                                        <input type="hidden" :name="'itens_personalizados[${pkgId}]['+idx+'][incluido]'" :value="item.incluido ? '1' : '0'">
                                        <div class="md:col-span-3">
                                            <label class="label-premium">Item</label>
                                            <input type="text" :name="'itens_personalizados[${pkgId}]['+idx+'][nome]'" class="input text-xs" x-model="item.nome" placeholder="Album, drone...">
                                        </div>
                                        <div class="md:col-span-4">
                                            <label class="label-premium">Descricao</label>
                                            <input type="text" :name="'itens_personalizados[${pkgId}]['+idx+'][descricao]'" class="input text-xs" x-model="item.descricao" placeholder="Detalhe do item">
                                        </div>
                                        <div class="md:col-span-2">
                                            <label class="label-premium">Preco</label>
                                            <input type="number" step="0.01" :name="'itens_personalizados[${pkgId}]['+idx+'][valor]'" class="input text-xs font-bold" x-model="item.valor" @input="recalcularPacote('${pkgId}')">
                                        </div>
                                        <div class="md:col-span-2 flex items-end">
                                            <label class="flex items-center gap-2 text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                                                <input type="checkbox" x-model="item.incluido" @change="recalcularPacote('${pkgId}')" class="w-4 h-4 rounded border-zinc-300">
                                                Incluso
                                            </label>
                                        </div>
                                        <div class="md:col-span-1 flex items-end justify-end">
                                            <button type="button" @click="removerItemPersonalizado('${pkgId}', idx)" class="bg-red-500/10 text-red-400 p-2 rounded-lg hover:bg-red-500/20 transition-colors">
                                                <i data-lucide="trash-2" class="w-4 h-4"></i>
                                            </button>
                                        </div>
                                    </div>
                                </template>
                            </div>

                            <div class="mt-6 pt-4 border-t border-zinc-100/50" x-show="${flag}" x-collapse>
                                <p class="text-[10px] font-black text-zinc-400 uppercase tracking-widest mb-4">Adicionais Disponíveis</p>
                                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
${upgradesHtml}
                                </div>
                            </div>
                        </div>`;
    })
    .join('\n');

  const style = `
    .proposal-stepper {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 10px;
        margin-bottom: 18px;
    }
    .proposal-stepper button {
        border: 1px solid rgba(255,255,255,0.08);
        background: rgba(255,255,255,0.04);
        color: rgba(255,255,255,0.45);
        border-radius: 14px;
        padding: 12px 10px;
        font-size: 10px;
        font-weight: 900;
        text-transform: uppercase;
        letter-spacing: .08em;
        transition: all .2s ease;
    }
    .proposal-stepper button.is-active {
        background: #fff;
        color: #000;
        border-color: #fff;
    }
    .proposal-stepper button.is-done {
        color: #10b981;
        border-color: rgba(16,185,129,.35);
    }
  `;

  const html = `
<div id="app-wrapper" class="${isModal ? 'is-modal-layout' : ''}">
    <main id="main-content" class="content-sheet ${isModal ? 'p-0' : ''}" x-data="proposta()">
        ${isModal ? '' : `
        <div class="app-topbar">
            <div class="top-nav">
                <a href="/dashboard.php">Visão Geral</a>
                <a href="/gerenciamento/propostas.php">Propostas</a>
                <a href="#" class="active">Nova Proposta</a>
            </div>
        </div>`}

        <div class="${isModal ? 'px-8 pt-8 mb-6' : 'mb-8'}" x-show="passo === 2">
            <h1 class="page-title text-2xl">Criar Nova Proposta</h1>
            <p class="page-subtitle text-zinc-500">Preencha os dados abaixo para gerar uma proposta personalizada com IA.</p>
        </div>

        <form id="formGerarProposta" class="grid grid-cols-1 lg:grid-cols-3 gap-6 ${isModal ? 'px-8 pb-12' : ''}">
            <input type="hidden" name="pasta_id" value="${esc(pastaId)}">

            <!-- PASSO 1: ESCOLHA DO TIPO -->
            <div x-show="passo === 1" class="lg:col-span-3 space-y-8 animate-fade-in py-10">
                <div class="text-center mb-12">
                    <h2 class="text-3xl font-black text-white mb-3 tracking-tight">Qual o tipo da nova proposta?</h2>
                    <p class="text-zinc-500 text-lg">Selecione o modelo base para começarmos a personalização.</p>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-6xl mx-auto px-4">
                    <!-- Marketing -->
                    <div @click="tipoProposta = 'marketing'; passo = 2; subPasso = 1; $nextTick(() => lucide.createIcons())" 
                         class="group cursor-pointer bg-white/5 border border-white/5 hover:border-white/20 rounded-[2.5rem] p-8 transition-all hover:bg-white/[0.08] text-center flex flex-col items-center justify-center min-h-[320px] backdrop-blur-md">
                        <div class="w-24 h-24 bg-white/5 rounded-[2.3rem] flex items-center justify-center mb-6 group-hover:scale-110 transition-all duration-500 group-hover:bg-white group-hover:text-black">
                            <i data-lucide="megaphone" class="w-10 h-10"></i>
                        </div>
                        <h3 class="font-black text-xl text-white">Marketing Digital</h3>
                        <p class="text-sm text-zinc-500 mt-3 leading-relaxed">Gestão de tráfego, social media e estratégia digital.</p>
                    </div>

                    <!-- Filmmaker -->
                    <div @click="tipoProposta = 'filmmaker'; passo = 2; subPasso = 1; $nextTick(() => lucide.createIcons())" 
                         class="group cursor-pointer bg-white/5 border border-white/5 hover:border-white/20 rounded-[2.5rem] p-8 transition-all hover:bg-white/[0.08] text-center flex flex-col items-center justify-center min-h-[320px] backdrop-blur-md">
                        <div class="w-24 h-24 bg-white/5 rounded-[2.3rem] flex items-center justify-center mb-6 group-hover:scale-110 transition-all duration-500 group-hover:bg-white group-hover:text-black">
                            <i data-lucide="video" class="w-10 h-10"></i>
                        </div>
                        <h3 class="font-black text-xl text-white">Filmmaker</h3>
                        <p class="text-sm text-zinc-500 mt-3 leading-relaxed">Produção de vídeos, reels e conteúdo cinematic.</p>
                    </div>

                    <!-- Casamento -->
                    <div @click="tipoProposta = 'casamento'; passo = 2; subPasso = 1; $nextTick(() => lucide.createIcons())" 
                         class="group cursor-pointer bg-white/5 border border-white/5 hover:border-white/20 rounded-[2.5rem] p-8 transition-all hover:bg-white/[0.08] text-center flex flex-col items-center justify-center min-h-[320px] backdrop-blur-md">
                        <div class="w-24 h-24 bg-white/5 rounded-[2.3rem] flex items-center justify-center mb-6 group-hover:scale-110 transition-all duration-500 group-hover:bg-white group-hover:text-black">
                            <i data-lucide="heart" class="w-10 h-10"></i>
                        </div>
                        <h3 class="font-black text-xl text-white">Casamento</h3>
                        <p class="text-sm text-zinc-500 mt-3 leading-relaxed">Fotografia e vídeo premium para casamentos.</p>
                    </div>

                    <!-- 15 Anos -->
                    <div @click="tipoProposta = '15anos'; passo = 2; subPasso = 1; $nextTick(() => lucide.createIcons())" 
                         class="group cursor-pointer bg-white/5 border border-white/5 hover:border-white/20 rounded-[2.5rem] p-8 transition-all hover:bg-white/[0.08] text-center flex flex-col items-center justify-center min-h-[320px] backdrop-blur-md">
                        <div class="w-24 h-24 bg-white/5 rounded-[2.3rem] flex items-center justify-center mb-6 group-hover:scale-110 transition-all duration-500 group-hover:bg-white group-hover:text-black">
                            <i data-lucide="star" class="w-10 h-10"></i>
                        </div>
                        <h3 class="font-black text-xl text-white">15 Anos</h3>
                        <p class="text-sm text-zinc-500 mt-3 leading-relaxed">Cobertura completa de festas de debutante.</p>
                    </div>

                    <!-- Site Institucional -->
                    <div @click="tipoProposta = 'site'; passo = 2; subPasso = 1; $nextTick(() => lucide.createIcons())" 
                         class="group cursor-pointer bg-white/5 border border-white/5 hover:border-white/20 rounded-[2.5rem] p-8 transition-all hover:bg-white/[0.08] text-center flex flex-col items-center justify-center min-h-[320px] backdrop-blur-md">
                        <div class="w-24 h-24 bg-white/5 rounded-[2.3rem] flex items-center justify-center mb-6 group-hover:scale-110 transition-all duration-500 group-hover:bg-white group-hover:text-black">
                            <i data-lucide="globe" class="w-10 h-10"></i>
                        </div>
                        <h3 class="font-black text-xl text-white">Site Institucional</h3>
                        <p class="text-sm text-zinc-500 mt-3 leading-relaxed">Site responsivo até 5 páginas, elegante e focado em conversão.</p>
                    </div>
                </div>
            </div>

            <!-- PASSO 2: DADOS DA PROPOSTA (COLUNA PRINCIPAL) -->
            <div x-show="passo === 2" class="lg:col-span-2 space-y-6 animate-fade-in" style="display: none;">
                <div class="flex items-center gap-2 mb-2">
                    <button type="button" @click="passo = 1" class="text-zinc-400 hover:text-zinc-900 transition-colors flex items-center gap-1 text-xs font-bold uppercase tracking-wider">
                        <i data-lucide="arrow-left" class="w-4 h-4"></i> Voltar para escolha de tipo
                    </button>
                </div>
                <div class="proposal-stepper" x-show="tipoProposta === 'casamento'">
                    <button type="button" @click="subPasso = 1" :class="{ 'is-active': subPasso === 1, 'is-done': subPasso > 1 }">1. Dados</button>
                    <button type="button" @click="subPasso = 2" :class="{ 'is-active': subPasso === 2, 'is-done': subPasso > 2 }">2. Pacotes</button>
                    <button type="button" @click="subPasso = 3" :class="{ 'is-active': subPasso === 3, 'is-done': subPasso > 3 }">3. Detalhes</button>
                    <button type="button" @click="subPasso = 4" :class="{ 'is-active': subPasso === 4 }">4. Gerar</button>
                </div>
                <!-- Informações Básicas (Oculto para Casamento) -->
                <section class="card p-6" x-show="tipoProposta !== 'casamento'">
                    <h3 class="text-sm font-bold text-zinc-900 mb-4">Informações Básicas</h3>
                    
                    <div class="flex gap-6 mb-6 pb-6 border-b border-zinc-100">
                        <label class="flex items-center gap-2 cursor-pointer">
                            <input type="radio" name="modo_cliente" value="cadastrado" checked class="w-4 h-4 border-zinc-300 text-zinc-900 focus:ring-zinc-900">
                            <span class="text-xs font-bold text-zinc-700">Cliente Cadastrado</span>
                        </label>
                        <label class="flex items-center gap-2 cursor-pointer">
                            <input type="radio" name="modo_cliente" value="lead" class="w-4 h-4 border-zinc-300 text-zinc-900 focus:ring-zinc-900">
                            <span class="text-xs font-bold text-zinc-700">Novo Lead / Prospect</span>
                        </label>
                    </div>

                    <div class="grid grid-cols-1 gap-6">
                        <!-- Modo Cliente Cadastrado -->
                        <div id="wrapperClienteCadastrado" class="form-group">
                            <label class="label">Selecione o Cliente</label>
                            <select name="cliente_id" id="cliente_id" class="input" :disabled="tipoProposta === 'casamento'">
                                <option value="">Selecione um cliente...</option>
${optionsClientes}
                            </select>
                        </div>
                        <div class="form-group">
                            <label class="label">Vincular Oportunidade (opcional)</label>
                            <select name="oportunidade_id" class="input">
                                <option value="">Nenhuma oportunidade</option>
${optionsOportunidades}
                            </select>
                            <p class="text-xs text-zinc-500 mt-2">Se um cliente for selecionado, a lista de oportunidades será filtrada para combinar com ele.</p>
                        </div>

                        <!-- Modo Novo Lead -->
                        <div id="wrapperNovoLead" class="hidden animate-fade-in" x-show="tipoProposta !== 'casamento'">
                            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div class="form-group">
                                    <label class="label">Nome da Empresa / Projeto</label>
                                    <input type="text" name="empresa_nome" class="input" placeholder="Ex: Innovare Solar" :required="modoCliente === 'lead' && tipoProposta !== 'casamento'">
                                </div>
                                <div class="form-group">
                                    <label class="label">Responsável(is)</label>
                                    <input type="text" name="responsavel" class="input" placeholder="Ex: João Silva, Maria Souza" :required="modoCliente === 'lead' && tipoProposta !== 'casamento'">
                                </div>
                            </div>
                        </div>

                        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div class="form-group">
                                <label class="label">WhatsApp do Cliente (Opcional)</label>
                                <input type="text" name="whatsapp" class="input" placeholder="Ex: 27999998888" :disabled="tipoProposta === 'casamento'">
                                <p class="text-[10px] text-zinc-500 mt-1">Apenas números com DDD. Será usado para enviar a proposta.</p>
                            </div>
                            <div class="form-group">
                                <label class="label">Tipo de Serviço</label>
                                <select name="tipo" id="tipoPropostaSelect" class="input" required x-model="tipoProposta" :disabled="tipoProposta === 'casamento'">
                                    <option value="marketing">Marketing Digital</option>
                                    <option value="casamento">Casamento</option>
                                    <option value="15anos">15 Anos</option>
                                    <option value="filmmaker">Filmmaker (Cinematic)</option>
                                    <option value="site">Site Institucional</option>
                                </select>
                            </div>
                        </div>

                        <div class="grid grid-cols-1 md:grid-cols-2 gap-4" x-show="tipoProposta !== 'casamento'">
                            <div class="form-group">
                                <label class="label">Título da Proposta</label>
                                <input type="text" name="titulo" class="input" placeholder="Ex: Gestão de Tráfego 2024" maxlength="60" :required="tipoProposta !== 'casamento'" :value="tipoProposta === 'casamento' ? (nomeNoivo + ' & ' + nomeNoiva) : ''">
                            </div>
                            <div class="form-group">
                                <label class="label">Subtítulo (Opcional)</label>
                                <input type="text" name="subtitulo" class="input" placeholder="Ex: Planejamento Estratégico Q3">
                            </div>
                        </div>

                        <div class="grid grid-cols-1 md:grid-cols-4 gap-4">
                            <div class="form-group">
                                <label class="label">Subtotal (R$)</label>
                                <input type="number" step="0.01" class="input bg-zinc-50 font-bold text-zinc-500" placeholder="0,00" readonly :value="valorSubtotal">
                            </div>
                            <div class="form-group">
                                <label class="label">Desconto</label>
                                <div class="flex">
                                    <input type="number" step="0.01" name="desconto_valor" class="input rounded-r-none border-r-0" placeholder="0,00" x-model="descontoValor" @input="recalcularTotal()">
                                    <select name="desconto_tipo" class="input rounded-l-none w-16 px-1 text-center font-bold bg-zinc-50" x-model="descontoTipo" @change="recalcularTotal()">
                                        <option value="porcentagem">%</option>
                                        <option value="fixo">R$</option>
                                    </select>
                                </div>
                            </div>
                            <div class="form-group">
                                <label class="label">Valor Total (Final)</label>
                                <input type="number" step="0.01" name="valor_total" class="input bg-zinc-100 font-bold text-zinc-900 border-zinc-300" placeholder="0,00" :required="tipoProposta !== 'casamento'" readonly x-model="valorTotal">
                                <p class="text-[10px] text-zinc-500 mt-1">Valor final após desconto.</p>
                            </div>
                            <div class="form-group" x-show="tipoProposta !== 'casamento'">
                                <label class="label">Tempo de Contrato</label>
                                <input type="number" name="meses_contrato" class="input" placeholder="Meses" x-model="mesesContrato" @input="recalcularTotal()">
                            </div>
                        </div>
                        <div class="form-group">
                            <label class="label">Forma de Pagamento</label>
                            <select name="forma_pagamento" class="input">
                                <option value="boleto_pix">Boleto / PIX</option>
                                <option value="cartao">Cartão de Crédito (+2,13%)</option>
                            </select>
                        </div>
                    </div>
                </section>

                <!-- CONFIGURAÇÕES DE SITE (pagamento parametrizável) -->
                <section class="card p-6" x-show="tipoProposta === 'site'">
                    <h2 class="section-header-premium">
                        <i data-lucide="globe" class="w-5 h-5 text-emerald-500"></i>
                        Site Institucional — Escopo & Pagamento Parametrizável
                    </h2>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                        <div class="form-group">
                            <label class="label-premium">Cliente (ex: Flávia Personal Chef)</label>
                            <input type="text" name="site_cliente_nome" class="input" x-model="siteClienteNome" placeholder="Flávia Personal Chef">
                        </div>
                        <div class="form-group">
                            <label class="label-premium">Categoria do projeto</label>
                            <input type="text" name="categoria_projeto" class="input" x-model="siteCategoria" placeholder="WEBSITE INSTITUCIONAL">
                        </div>
                    </div>
                    <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                        <div class="form-group">
                            <label class="label-premium">Valor total (R$)</label>
                            <input type="number" step="0.01" name="site_valor_total" class="input font-bold" x-model="siteValorTotal" @input="siteRecalcularParcelas()" placeholder="2200.00">
                        </div>
                        <div class="form-group">
                            <label class="label-premium">Modelo</label>
                            <select name="site_pagamento_modelo" class="input" x-model="sitePagamentoModelo" @change="siteRecalcularParcelas()">
                                <option value="parcelado">Parcelado</option>
                                <option value="avista">À vista</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label class="label-premium">Forma</label>
                            <select name="site_pagamento_forma" class="input" x-model="sitePagamentoForma">
                                <option value="pix_boleto">PIX / Boleto</option>
                                <option value="boleto_pix">Boleto / PIX</option>
                                <option value="cartao">Cartão de crédito</option>
                                <option value="pix">PIX</option>
                            </select>
                        </div>
                    </div>
                    <div class="form-group mb-2" x-show="sitePagamentoModelo === 'parcelado'">
                        <label class="label-premium">Parcelas (parametrizável — some deve bater com valor total)</label>
                        <template x-for="(parc, idx) in siteParcelas" :key="idx">
                            <div class="grid grid-cols-12 gap-2 mb-2 p-3 rounded-xl bg-zinc-50 border border-zinc-100">
                                <div class="col-span-1 flex items-center justify-center font-bold text-xs" x-text="'#'+parc.n"></div>
                                <div class="col-span-5"><input type="text" :name="'site_pagamento_parcelas['+idx+'][label]'" class="input text-xs" x-model="parc.label" placeholder="Na aprovação"></div>
                                <div class="col-span-3"><input type="number" step="0.01" :name="'site_pagamento_parcelas['+idx+'][valor]'" class="input text-xs font-bold" x-model="parc.valor" @input="siteRecalcularTotal()"></div>
                                <div class="col-span-2"><input type="text" :name="'site_pagamento_parcelas['+idx+'][vencimento]'" class="input text-xs" x-model="parc.vencimento" placeholder="na_aprovacao"></div>
                                <div class="col-span-1 flex items-center justify-end"><button type="button" @click="siteRemoverParcela(idx)" class="text-red-500 hover:text-red-700"><i data-lucide="trash-2" class="w-4 h-4"></i></button></div>
                            </div>
                        </template>
                        <button type="button" @click="siteAdicionarParcela()" class="mt-2 text-xs font-bold text-emerald-600 hover:underline">+ Adicionar parcela</button>
                        <p class="text-[10px] text-zinc-500 mt-2">Soma parcelas: <span x-text="siteSomaParcelasFmt"></span> · Total: <span x-text="siteValorTotalFmt"></span> <span x-show="!siteParcelasOk" class="text-red-500 font-bold"> — ajuste os valores</span></p>
                    </div>
                    <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                        <div class="form-group">
                            <label class="label-premium">Prazo (dias úteis)</label>
                            <input type="number" name="site_prazo_dias" class="input" x-model="sitePrazoDias" placeholder="12">
                        </div>
                        <div class="form-group">
                            <label class="label-premium">Validade (dias corridos)</label>
                            <input type="number" name="site_validade_dias" class="input" x-model="siteValidadeDias" placeholder="10">
                        </div>
                        <div class="form-group">
                            <label class="label-premium">Data emissão</label>
                            <input type="date" name="site_data_emissao" class="input" x-model="siteDataEmissao">
                        </div>
                    </div>
                    <div class="form-group mb-4">
                        <label class="label-premium">Observação de pagamento (opcional)</label>
                        <input type="text" name="site_pagamento_obs" class="input text-xs" x-model="sitePagamentoObs" placeholder="Publicação definitiva após quitação total">
                    </div>
                    <div class="form-group">
                        <label class="label-premium">Objetivo / briefing (opcional — vai para slide 2)</label>
                        <textarea name="site_objetivo" class="input text-xs" x-model="siteObjetivo" rows="3" placeholder="Ex: presença digital elegante para a Flávia Personal Chef..."></textarea>
                    </div>
                </section>

                <!-- CONFIGURAÇÕES DE CASAMENTO -->
                <section class="card p-6" x-show="tipoProposta === 'casamento' && subPasso === 1">
                    <h2 class="section-header-premium">
                        <i data-lucide="heart" class="w-5 h-5 text-rose-500"></i>
                        Dados do Casamento
                    </h2>

                    <!-- Campos movidos de Informações Básicas -->
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8 pb-8 border-b border-zinc-100/50">
                        <input type="hidden" name="modo_cliente" value="lead" :disabled="tipoProposta !== 'casamento'">
                        <div class="form-group" x-show="tipoProposta !== 'casamento'">
                            <label class="label-premium">Selecione o Cliente</label>
                            <select name="cliente_id" id="cliente_id_casamento" class="input" disabled>
                                <option value="">Selecione um cliente...</option>
${optionsClientes}
                            </select>
                        </div>
                        <div class="form-group">
                            <label class="label-premium">WhatsApp do Cliente</label>
                            <input type="text" name="whatsapp" class="input" x-model="whatsapp" placeholder="Ex: 27999998888" :disabled="tipoProposta !== 'casamento'">
                        </div>
                        <div class="form-group">
                            <label class="label-premium">Vínculo do Contato</label>
                            <div class="flex gap-4 mt-2">
                                <label class="flex items-center gap-2 cursor-pointer">
                                    <input type="radio" name="contato_tipo" value="noiva" checked class="w-4 h-4 border-zinc-700 text-rose-500 focus:ring-rose-500">
                                    <span class="text-[10px] font-bold text-zinc-400 uppercase">Noiva</span>
                                </label>
                                <label class="flex items-center gap-2 cursor-pointer">
                                    <input type="radio" name="contato_tipo" value="noivo" class="w-4 h-4 border-zinc-300 text-blue-500 focus:ring-blue-500">
                                    <span class="text-[10px] font-bold text-zinc-400 uppercase">Noivo</span>
                                </label>
                                <label class="flex items-center gap-2 cursor-pointer">
                                    <input type="radio" name="contato_tipo" value="outro" class="w-4 h-4 border-zinc-300 text-zinc-500 focus:ring-zinc-500">
                                    <span class="text-[10px] font-bold text-zinc-400 uppercase">Outro</span>
                                </label>
                            </div>
                        </div>
                        <div class="form-group" x-show="tipoProposta !== 'casamento'">
                            <label class="label-premium">Forma de Pagamento</label>
                            <select name="forma_pagamento" class="input" :disabled="tipoProposta !== 'casamento'">
                                <option value="boleto_pix">Boleto / PIX</option>
                                <option value="cartao">Cartão de Crédito (+2,13%)</option>
                            </select>
                        </div>
                        <input type="hidden" name="tipo" value="casamento" :disabled="tipoProposta !== 'casamento'">
                    </div>

                    <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                        <div class="form-group">
                            <label class="label-premium">Nome do Noivo</label>
                            <input type="text" name="nome_noivo" class="input" x-model="nomeNoivo" placeholder="Ex: Rodolfo Elias" :required="tipoProposta === 'casamento'">
                        </div>
                        <div class="form-group">
                            <label class="label-premium">Nome da Noiva</label>
                            <input type="text" name="nome_noiva" class="input" x-model="nomeNoiva" placeholder="Ex: Rhuana Fonseca" :required="tipoProposta === 'casamento'">
                        </div>
                        <div class="form-group">
                            <label class="label-premium">Data do Casamento</label>
                            <input type="text" name="data_casamento" class="input js-datepicker" x-model="dataCasamento" placeholder="Selecione a data" x-init="flatpickr($el, { locale: 'pt', dateFormat: 'Y-m-d', altInput: true, altFormat: 'd/m/Y' })">
                        </div>
                    </div>

                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8 pb-8 border-b border-zinc-100/50">
                        <div class="form-group">
                            <label class="label-premium">Data Limite para Desconto</label>
                            <input type="text" name="data_limite_desconto" class="input js-datepicker" x-model="dataLimiteDesconto" placeholder="Selecione a data" x-init="flatpickr($el, { locale: 'pt', dateFormat: 'd/m/Y' })">
                        </div>
                        <div class="form-group">
                            <label class="label-premium">Condição Especial</label>
                            <input type="text" name="condicao_especial" class="input" x-model="condicaoEspecial" placeholder="Ex: Condição especial p/ amigos lagoinha">
                        </div>
                    </div>
                    
                    <div class="form-group mb-8 pb-8 border-b border-zinc-100/50">
                        <label class="label-premium">Briefing do casal para IA</label>
                        <textarea name="briefing" class="input text-xs leading-relaxed" x-model="briefingCasal" rows="4" placeholder="Conte a historia do casal, estilo do casamento, prioridades, preferencias, referencias e qualquer detalhe emocional que deve aparecer nos textos variaveis."></textarea>
                        <p class="text-[10px] text-zinc-500 mt-2">Esse briefing alimenta a IA. Se a mensagem pessoal ficar em branco, ela sera gerada a partir daqui.</p>
                    </div>

                </section>

                <section class="card p-6" x-show="tipoProposta === 'casamento' && subPasso === 2">
                    <h2 class="section-header-premium">
                        <i data-lucide="package-check" class="w-5 h-5 text-amber-400"></i>
                        Pacotes e adicionais
                    </h2>
                    <div class="space-y-6">
                    <div class="space-y-6">
${pkgCards}

                        <div class="border-t border-zinc-100/50 pt-8 mt-8">
                            <div class="form-group">
                                <label class="label-premium">Pacote dado andamento</label>
                                <select name="pacote_dado_andamento" class="input" x-model="pacoteDadoAndamento" :disabled="tipoProposta !== 'casamento'">
                                    <option value="">Ainda não definido</option>
                                    <option value="heritage" x-show="showHeritage">Experiência Heritage</option>
                                    <option value="cinematic" x-show="showCinematic">Experiência Cinematic</option>
                                    <option value="essencial" x-show="showEssencial">Registro Essencial</option>
                                </select>
                                <p class="text-[10px] text-zinc-500 mt-2">Escolha qual pacote será usado ao gerar contrato, cobrança e próximos passos.</p>
                            </div>
                        </div>

                        <div class="border-t border-zinc-100/50 pt-8 mt-8">
                            <h4 class="text-[11px] font-black text-zinc-400 uppercase tracking-[0.2em] mb-6">Andamento da proposta</h4>
                            <div class="space-y-6">
                                <div class="form-group">
                                    <label class="label-premium">Versao</label>
                                    <input type="text" name="versao_proposta" class="input" x-model="versaoProposta" placeholder="v2">
                                </div>
                                <div class="form-group">
                                    <label class="label-premium">Ajustes apos alinhamento</label>
                                    <textarea name="atualizacoes_versao" class="input text-xs leading-relaxed" x-model="atualizacoesVersao" rows="3" placeholder="Inclusao de 1 album para os clientes.&#10;Inclusao de captacao por drone.&#10;Consolidacao do investimento em um valor unico."></textarea>
                                </div>
                                <div class="form-group">
                                    <label class="label-premium">Andamento da proposta</label>
                                    <textarea name="andamento_proposta" class="input text-xs leading-relaxed" x-model="andamentoProposta" rows="4" placeholder="20/05/2026 | Proposta inicial enviada | Pacote fotografico e galeria digital | Comercial | Enviada&#10;26/05/2026 | Proposta revisada | Album e drone incluidos com preco unico | Comercial + IA | Pronta para envio"></textarea>
                                    <label class="flex items-center gap-2 mt-3 text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
                                        <input type="checkbox" name="mostrar_andamento_cliente" x-model="mostrarAndamentoCliente" class="w-4 h-4 rounded border-zinc-300">
                                        Mostrar andamento para o cliente
                                    </label>
                                </div>
                            </div>
                        </div>

                        <div class="border-t border-zinc-100/50 pt-8 mt-8">
                            <h4 class="text-[11px] font-black text-zinc-400 uppercase tracking-[0.2em] mb-6">Condições de Pagamento e Reserva</h4>
                            <div class="space-y-6">
                                <div class="form-group">
                                    <label class="label-premium">Texto Geral de Reserva (Contrato)</label>
                                    <div class="contract-block">
                                        <textarea name="condicoes_reserva" class="w-full bg-transparent border-0 focus:ring-0 p-0 text-xs leading-relaxed" x-model="condicoesReserva" rows="3"></textarea>
                                    </div>
                                    <p class="text-[10px] text-zinc-400 mt-2 italic">Este texto aparece no final da proposta como cláusula legal.</p>
                                </div>
                                <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div class="form-group">
                                        <label class="label-premium">Heritage & Cinematic (Parcelamento)</label>
                                        <input type="text" name="condicoes_heritage_cinematic" class="input text-xs" x-model="condicoesHeritageCinematic">
                                    </div>
                                    <div class="form-group">
                                        <label class="label-premium">Registro Essencial (Parcelamento)</label>
                                        <input type="text" name="condicoes_essencial" class="input text-xs" x-model="condicoesEssencial">
                                    </div>
                                </div>
                            </div>
                        </div>

                    </div>
                </section>

                <section class="card p-6" x-show="tipoProposta === 'casamento' && subPasso === 3">
                    <h3 class="text-sm font-bold text-zinc-900 mb-6 flex items-center gap-2">
                        <i data-lucide="heart" class="w-4 h-4 text-zinc-400"></i> Personalização Premium
                    </h3>
                    
                    <div class="space-y-6">
                        <!-- Mensagem e Validade -->
                        <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
                            <div class="md:col-span-2">
                                <label class="label">Mensagem Pessoal (Página 02)</label>
                                <textarea name="mensagem_pessoal" class="input text-xs" x-model="mensagemPessoal" rows="3" placeholder="Opcional. Deixe em branco para a IA gerar usando o briefing do casal."></textarea>
                            </div>
                            <div>
                                <label class="label">Validade da Proposta (Dias)</label>
                                <input type="number" name="validade_proposta" class="input" x-model="validadeProposta">
                            </div>
                        </div>

                        <!-- Prazos e Contatos -->
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div class="p-4 border border-zinc-100 rounded-2xl bg-zinc-50/50">
                                <h4 class="text-xs font-bold text-zinc-900 uppercase tracking-wider mb-4">Cronograma de Entrega</h4>
                                <div class="grid grid-cols-2 gap-4">
                                    <div>
                                        <label class="label">Prazo Prévias</label>
                                        <input type="text" name="prazo_previas" class="input" x-model="prazoPrevias">
                                    </div>
                                    <div>
                                        <label class="label">Prazo Material Final</label>
                                        <input type="text" name="prazo_final" class="input" x-model="prazoFinal">
                                    </div>
                                </div>
                            </div>
                            <div class="p-4 border border-zinc-100 rounded-2xl bg-zinc-50/50">
                                <h4 class="text-xs font-bold text-zinc-900 uppercase tracking-wider mb-4">Contatos da Proposta</h4>
                                <div class="grid grid-cols-2 gap-4">
                                    <div class="col-span-2">
                                        <label class="label">Instagram</label>
                                        <input type="text" name="instagram_handle" class="input" x-model="instagramHandle">
                                    </div>
                                    <div>
                                        <label class="label">E-mail</label>
                                        <input type="text" name="email_contato" class="input" x-model="emailContato">
                                    </div>
                                    <div>
                                        <label class="label">WhatsApp</label>
                                        <input type="text" name="whatsapp_numero" class="input" x-model="whatsappNumero">
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- Depoimentos -->
                        <div class="p-4 border border-zinc-100 rounded-2xl bg-zinc-50/50">
                            <h4 class="text-xs font-bold text-zinc-900 uppercase tracking-wider mb-4">Depoimentos (Prova Social)</h4>
                            <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div class="space-y-3">
                                    <label class="label">Depoimento 01</label>
                                    <textarea name="depoimento_01_texto" class="input text-xs" x-model="depoimento01Texto" rows="2"></textarea>
                                    <input type="text" name="depoimento_01_autor" class="input text-xs" x-model="depoimento01Autor" placeholder="Nome do Casal">
                                </div>
                                <div class="space-y-3">
                                    <label class="label">Depoimento 02</label>
                                    <textarea name="depoimento_02_texto" class="input text-xs" x-model="depoimento02Texto" rows="2"></textarea>
                                    <input type="text" name="depoimento_02_autor" class="input text-xs" x-model="depoimento02Autor" placeholder="Nome do Casal">
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                <section class="card p-6" id="sectionServicos" x-show="tipoProposta !== 'casamento'">
                    <div class="flex items-center justify-between mb-4">
                        <h3 class="text-sm font-bold text-zinc-900">Serviços Inclusos</h3>
                        <button type="button" @click="adicionarServico()" class="text-[10px] bg-zinc-900 text-white px-3 py-1.5 rounded-lg font-bold hover:bg-zinc-800 transition-all flex items-center gap-1">
                            <i data-lucide="plus" class="w-3 h-3"></i> Adicionar Serviço
                        </button>
                    </div>

                    <div class="space-y-6">
                        <template x-for="(item, index) in servicosSelecionados" :key="index">
                            <div class="p-4 border border-zinc-100 rounded-xl bg-zinc-50/50 relative group animate-fade-in">
                                <div class="grid grid-cols-1 md:grid-cols-12 gap-4">
                                    <!-- Seleção de Serviço -->
                                    <div class="md:col-span-4">
                                        <label class="text-[10px] font-bold text-zinc-500 uppercase mb-1 block">Serviço</label>
                                        <select :name="'servicos['+index+'][id]'" class="input py-2" x-model="item.id" @change="atualizarDadosServico(index)">
                                            <option value="">Selecione um serviço...</option>
${optionsServicos}
                                        </select>
                                    </div>

                                    <!-- Tipo de Cobrança -->
                                    <div class="md:col-span-3">
                                        <label class="text-[10px] font-bold text-zinc-500 uppercase mb-1 block">Modo de Cobrança</label>
                                        <select :name="'servicos['+index+'][tipo_cobranca]'" class="input py-2" x-model="item.tipo_cobranca" @change="recalcularTotal()">
                                            <option value="recorrente">Recorrente (Mensal)</option>
                                            <option value="pontual">Pontual (Única/Frequência)</option>
                                        </select>
                                    </div>

                                    <!-- Frequência (Se Pontual) -->
                                    <div class="md:col-span-2" x-show="item.tipo_cobranca === 'pontual'">
                                        <label class="text-[10px] font-bold text-zinc-500 uppercase mb-1 block">Frequência/Mês</label>
                                        <input type="number" :name="'servicos['+index+'][frequencia]'" class="input py-2" x-model="item.frequencia" @input="recalcularTotal()" min="1" placeholder="Ex: 1">
                                    </div>

                                    <!-- Valor Base -->
                                    <div class="md:col-span-2">
                                        <label class="text-[10px] font-bold text-zinc-500 uppercase mb-1 block" x-text="item.tipo_cobranca === 'pontual' ? 'Valor Único' : 'Valor Mensal'"></label>
                                        <input type="number" step="0.01" :name="'servicos['+index+'][valor]'" class="input py-2 font-bold" x-model="item.valor" @input="recalcularTotal()">
                                        <input type="hidden" :name="'servicos['+index+'][valor_mensal]'" :value="item.valor_mensal">
                                    </div>

                                    <!-- Botão Remover -->
                                    <div class="md:col-span-1 flex items-end justify-end">
                                        <button type="button" @click="removerServico(index)" class="bg-red-50 text-red-500 p-2 rounded-lg hover:bg-red-100 transition-colors">
                                            <i data-lucide="trash-2" class="w-4 h-4"></i>
                                        </button>
                                    </div>
                                </div>

                                <!-- Resumo do Cálculo -->
                                <div class="mt-3 pt-3 border-t border-zinc-200/50 flex items-center justify-between">
                                    <div class="flex gap-4">
                                        <p class="text-[10px] text-zinc-400 italic" x-show="item.tipo_cobranca === 'pontual' && item.frequencia <= 1">
                                            * Valor único diluído em <span x-text="mesesContrato"></span> meses de contrato.
                                        </p>
                                        <p class="text-[10px] text-zinc-400 italic" x-show="item.tipo_cobranca === 'pontual' && item.frequencia > 1">
                                            * Frequência mensal detectada. Usando valor de contrato.
                                        </p>
                                    </div>
                                    <div class="text-right">
                                        <span class="text-[10px] font-bold text-zinc-400 uppercase">Total Mensal:</span>
                                        <span class="text-xs font-bold text-zinc-900" x-text="new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.valor_mensal || 0)"></span>
                                    </div>
                                </div>
                            </div>
                        </template>

                        <div x-show="servicosSelecionados.length === 0" class="text-center py-8 border-2 border-dashed border-zinc-100 rounded-xl">
                            <i data-lucide="layers" class="w-8 h-8 text-zinc-300 mx-auto mb-2"></i>
                            <p class="text-xs text-zinc-500">Nenhum serviço adicionado ainda.</p>
                            <button type="button" @click="adicionarServico()" class="text-xs text-zinc-900 font-bold mt-2 hover:underline">Clique para adicionar</button>
                        </div>
                    </div>
                </section>

                <section class="card p-6" x-show="tipoProposta !== 'casamento'">
                    <h3 class="text-sm font-bold text-zinc-900 mb-4">Estratégia & Cronograma</h3>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                        <div class="form-group">
                            <label class="label">Data Prevista de Início</label>
                            <input type="text" name="data_inicio" class="input js-datepicker" value="${dataISO()}" x-init="flatpickr($el, { locale: 'pt', dateFormat: 'Y-m-d', altInput: true, altFormat: 'd/m/Y' })">
                            <p class="text-[10px] text-zinc-500 mt-1">Data que aparecerá no cronograma da proposta.</p>
                        </div>
                        <div class="form-group">
                            <label class="label">Validade da Proposta</label>
                            <input type="text" name="validade" class="input js-datepicker" value="${dataISO(15)}" x-init="flatpickr($el, { locale: 'pt', dateFormat: 'Y-m-d', altInput: true, altFormat: 'd/m/Y' })">
                            <p class="text-[10px] text-zinc-500 mt-1">Até quando os valores e condições são garantidos.</p>
                        </div>
                    </div>
                    <div class="form-group">
                        <label class="label">Objetivo do Projeto (Será refinado por IA)</label>
                        <textarea name="objetivo" class="input min-h-[100px]" maxlength="1020" placeholder="Ex: Fortalecer a marca Innovare Solar como referência em energia limpa no ES, aumentar captação de leads e fechar novos contratos..."></textarea>
                        <p class="text-[10px] text-zinc-500 mt-1">Máximo de 1020 caracteres. Este texto será reescrito pela IA para a Sessão 3 da proposta.</p>
                    </div>
                </section>

                <section class="card p-6" x-show="tipoProposta !== 'casamento'">
                    <h3 class="text-sm font-bold text-zinc-900 mb-4">Opção Adicional (Upsell)</h3>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                        <div class="form-group">
                            <label class="label">Título da Opção</label>
                            <input type="text" name="adicional_titulo" class="input" placeholder="Ex: VÍDEOS PARA REELS">
                        </div>
                        <div class="form-group">
                            <label class="label">Valor da Opção (R$/mês)</label>
                            <input type="number" step="0.01" name="adicional_valor" class="input" placeholder="0,00">
                        </div>
                        <div class="form-group">
                            <label class="label">Fornecedor Vinculado (Custo Externo)</label>
                            <select name="adicional_fornecedor_id" class="input">
                                <option value="">Nenhum fornecedor</option>
${optionsFornecedores}
                            </select>
                        </div>
                    </div>
                    <div class="form-group">
                        <label class="label">Descrição da Opção</label>
                        <textarea name="adicional_descricao" class="input min-h-[80px]" placeholder="Ex: Sessão mensal de até 3h de gravação com entrega de 8 vídeos para Reels..."></textarea>
                    </div>
                </section>

                <section class="card p-6" x-show="tipoProposta !== 'casamento'">
                    <h3 class="text-sm font-bold text-zinc-900 mb-4">Briefing para IA</h3>
                    <div class="form-group">
                        <label class="label">Instruções Adicionais (Opcional)</label>
                        <textarea name="briefing" class="input min-h-[120px]" placeholder="Dê detalhes sobre o cliente ou o projeto para que a IA gere textos mais precisos..."></textarea>
                    </div>
                </section>

                <section class="card p-6" x-show="tipoProposta === 'casamento' && subPasso === 4">
                    <h3 class="section-header-premium">
                        <i data-lucide="check-circle" class="w-5 h-5 text-emerald-400"></i>
                        Revisar e gerar
                    </h3>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-zinc-400">
                        <div class="p-4 rounded-2xl bg-white/5 border border-white/5">
                            <p class="text-[10px] uppercase tracking-widest font-black mb-1">Casal</p>
                            <p class="font-bold text-white" x-text="(nomeNoivo || 'Noivo') + ' & ' + (nomeNoiva || 'Noiva')"></p>
                        </div>
                        <div class="p-4 rounded-2xl bg-white/5 border border-white/5">
                            <p class="text-[10px] uppercase tracking-widest font-black mb-1">Pacote em andamento</p>
                            <p class="font-bold text-white" x-text="pacoteDadoAndamento || 'Ainda não definido'"></p>
                        </div>
                    </div>
                    <p class="text-xs text-zinc-500 mt-4">Se estiver tudo certo, use o botão ao lado para gerar a proposta web.</p>
                </section>

                <div class="flex items-center justify-between gap-4 pt-2" x-show="tipoProposta === 'casamento'">
                    <button type="button" @click="subPasso = Math.max(1, subPasso - 1); $nextTick(() => lucide.createIcons())" class="px-6 h-12 rounded-xl bg-white/5 text-white font-bold border border-white/10 hover:bg-white/10 transition-all flex items-center gap-2" x-show="subPasso > 1">
                        <i data-lucide="arrow-left" class="w-4 h-4"></i>
                        Voltar
                    </button>
                    <span x-show="subPasso === 1"></span>
                    <button type="button" @click="subPasso = Math.min(4, subPasso + 1); $nextTick(() => lucide.createIcons())" class="ml-auto px-8 h-12 rounded-xl bg-white text-black font-bold hover:bg-zinc-100 transition-all flex items-center gap-2" x-show="subPasso < 4">
                        Próximo
                        <i data-lucide="arrow-right" class="w-4 h-4"></i>
                    </button>
                </div>
            </div>

            <!-- PASSO 2: SIDEBAR (COLUNA LATERAL) -->
            <div x-show="passo === 2 && (tipoProposta !== 'casamento' || subPasso === 4)" class="lg:col-span-1 space-y-6 animate-fade-in" style="display: none;">
                <section class="card p-6 bg-zinc-900 text-white shadow-xl shadow-zinc-900/20 border-0">
                    <h3 class="text-sm font-bold mb-4 opacity-80">Ações</h3>
                    <button type="submit" id="btnGerar" class="w-full h-12 rounded-xl font-bold bg-white text-black hover:bg-zinc-100 transition-all flex items-center justify-center gap-2 group !text-black">
                        <i data-lucide="sparkles" class="w-5 h-5 text-zinc-500 group-hover:text-black transition-colors !text-zinc-900"></i>
                        Gerar Proposta Web
                    </button>
                    <p class="mt-4 text-[11px] opacity-60 text-center">
                        Ao clicar em gerar, nossa IA irá processar os dados e criar uma página exclusiva para o cliente.
                    </p>
                </section>

                <div id="resultadoProposta" class="hidden animate-fade-in">
                    <section class="card p-6 border-2 border-emerald-500">
                        <div class="flex items-center gap-3 text-emerald-600 mb-4">
                            <i data-lucide="check-circle" class="w-5 h-5"></i>
                            <span class="font-bold text-sm">Gerada com Sucesso!</span>
                        </div>
                        <p class="text-xs text-zinc-600 mb-4">A proposta já está online. Você pode copiar o link ou visualizar agora.</p>
                        <div class="space-y-2">
                            <div class="grid grid-cols-1 gap-2">
                                <a href="#" id="linkVisualizar" target="_blank" class="btn-primary w-full justify-center py-3">
                                    <i data-lucide="external-link" class="w-4 h-4"></i>
                                    Visualizar Proposta
                                </a>
                                <button type="button" id="btnWhatsApp" class="w-full py-3 rounded-xl bg-[#25D366] text-white font-bold hover:bg-[#20ba59] transition-all flex items-center justify-center gap-2">
                                    <i class="fab fa-whatsapp text-lg"></i>
                                    Enviar via WhatsApp
                                </button>
                                <button type="button" id="btnCopiarLink" class="btn-secondary w-full justify-center gap-2 py-3">
                                    <i data-lucide="copy" class="w-4 h-4"></i>
                                    Copiar Link
                                </button>
                            </div>
                        </div>
                    </section>
                </div>
            </div>
        </form>
    </main>
</div>
`;

  const valorHeritage = Number(heritagePkg?.preco_venda ?? 18900) || 18900;
  const baseHeritage = valorHeritage.toFixed(2);
  const valorCinematic = Number(cinematicPkg?.preco_venda ?? 11900) || 11900;
  const baseCinematic = valorCinematic.toFixed(2);
  const valorEssencial = Number(essencialPkg?.preco_venda ?? 5900) || 5900;
  const baseEssencial = valorEssencial.toFixed(2);

  const alpineScript = `
// 1. Registro do componente Alpine.js (Escopo Global)
window.proposta = function() {
    return {
        catalogoServicos: ${servicosJson},
        servicosSelecionados: [],
        valorSubtotal: 0,
        descontoValor: 0,
        descontoTipo: 'porcentagem',
        valorTotal: 0,
        tipoProposta: 'marketing',
        passo: 1,
        subPasso: 1,
        mesesContrato: 12,
        // Site Institucional (parametrizável)
        siteClienteNome: 'Flávia Personal Chef',
        siteCategoria: 'WEBSITE INSTITUCIONAL',
        siteValorTotal: 2200,
        sitePagamentoModelo: 'parcelado',
        sitePagamentoForma: 'pix_boleto',
        siteParcelas: [{ n: 1, label: 'Na aprovação', valor: 1100, vencimento: 'na_aprovacao' }, { n: 2, label: 'Na entrega / aprovação final', valor: 1100, vencimento: 'na_entrega' }],
        sitePrazoDias: 12,
        siteValidadeDias: 10,
        siteDataEmissao: new Date().toISOString().slice(0,10),
        sitePagamentoObs: 'Publicação definitiva após quitação total',
        siteObjetivo: '',
        siteSomaParcelasFmt: 'R$ 2.200,00',
        siteValorTotalFmt: 'R$ 2.200,00',
        siteParcelasOk: true,
        // Campos de Casamento
        nomeNoivo: '',
        nomeNoiva: '',
        dataCasamento: '',
        dataLimiteDesconto: '',
        condicaoEspecial: '',
        // Visibilidade de Pacotes (Casamento)
        showHeritage: true,
        showCinematic: true,
        showEssencial: true,
        pacoteDadoAndamento: '${pacoteDadoAndamento}',
        
        // Upgrades Selecionados (Inicia tudo como true para facilitar)
        includeBoudoirHeritage: true,
        includePreweddingHeritage: true,
        includeBoudoirCinematic: true,
        includePreweddingCinematic: true,
        includeBoudoirEssencial: true,
        includePreweddingEssencial: true,
        
        // Mantido para compatibilidade global se necessário
        includeBoudoir: true,
        includePrewedding: true,

        valorHeritage: ${valorHeritage},
        baseHeritage: '${baseHeritage}',
        itensHeritage: ${jsonParaJs(beneficiosH)},
        valorCinematic: ${valorCinematic},
        baseCinematic: '${baseCinematic}',
        itensCinematic: ${jsonParaJs(beneficiosC)},
        valorEssencial: ${valorEssencial},
        baseEssencial: '${baseEssencial}',
        itensEssencial: ${jsonParaJs(beneficiosE)},
        valorBoudoir: '',
        valorPrewedding: '',
        itensPersonalizados: {
            heritage: [],
            cinematic: [],
            essencial: []
        },
        upgrades: {
            heritage: {},
            cinematic: {},
            essencial: {}
        },
        briefingCasal: '',
        atualizacoesVersao: 'Inclusao de 1 album para os clientes.\\nInclusao de captacao por drone.\\nConsolidacao do investimento em um valor unico.',
        andamentoProposta: '',
        mostrarAndamentoCliente: true,
        versaoProposta: 'v2',
        condicoesReserva: 'A reserva da data é oficializada mediante a assinatura do contrato e o pagamento do sinal (entrada), que pode ser de 20% ou 25% do valor do pacote escolhido.\\nOpções de Parcelamento: Oferecemos flexibilidade para que o saldo seja quitado de forma equilibrada até a data do evento:',
        condicoesHeritageCinematic: 'Entrada de 20% + Saldo parcelado em até 6x (dependendo do pacote selecionado)',
        condicoesEssencial: 'Entrada de 25% + Saldo parcelado em até 5x (dependendo do pacote selecionado)',
        
        // Novos campos dinâmicos para Proposta de Casamento
        mensagemPessoal: '',
        prazoPrevias: '48 horas',
        prazoFinal: '60 dias úteis',
        validadeProposta: '7',
        instagramHandle: '@distintowedding',
        emailContato: 'contato@wedistinto.com',
        whatsappNumero: '+55 27 9 8858-6935',
        depoimento01Texto: 'Foi a melhor escolha que fizemos. Eles capturaram a essência do nosso dia de uma forma que nunca imaginamos.',
        depoimento01Autor: 'Fernanda & Thiago',
        depoimento02Texto: 'A sensibilidade da equipe é indescritível. Cada vez que vemos o vídeo, nos emocionamos como se estivéssemos lá de novo.',
        depoimento02Autor: 'Mariana & Lucas',
        
        init() {
            this.siteRecalcularTotal();
            if (this.tipoProposta !== 'casamento' && this.servicosSelecionados.length === 0) {
                this.adicionarServico();
            }
            
            this.$watch('tipoProposta', (value) => {
                if (value !== 'casamento' && this.servicosSelecionados.length === 0) {
                    this.adicionarServico();
                }
                const section = document.getElementById('sectionServicos');
                if (section) {
                    if (value !== 'casamento') {
                        section.classList.remove('hidden');
                    } else {
                        section.classList.add('hidden');
                    }
                }
            });
        },

        adicionarServico() {
            this.servicosSelecionados.push({ id: '', valor: 0, tipo_cobranca: 'recorrente', frequencia: 1, valor_mensal: 0 });
            this.$nextTick(() => { if (window.lucide) lucide.createIcons(); });
        },

        removerServico(index) {
            this.servicosSelecionados.splice(index, 1);
            this.recalcularTotal();
        },

        formatCurrency(valor) {
            return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(parseFloat(valor || 0));
        },

        adicionarItemPersonalizado(pacote) {
            this.itensPersonalizados[pacote].push({ nome: '', descricao: '', valor: 0, incluido: true });
            this.recalcularPacote(pacote);
            this.$nextTick(() => { if (window.lucide) lucide.createIcons(); });
        },

        removerItemPersonalizado(pacote, index) {
            this.itensPersonalizados[pacote].splice(index, 1);
            this.recalcularPacote(pacote);
        },

        recalcularPacote(pacote) {
            const mapa = {
                heritage: ['baseHeritage', 'valorHeritage'],
                cinematic: ['baseCinematic', 'valorCinematic'],
                essencial: ['baseEssencial', 'valorEssencial']
            };
            const [baseKey, totalKey] = mapa[pacote];
            const base = parseFloat(String(this[baseKey] || 0).replace(',', '.')) || 0;
            const extras = (this.itensPersonalizados[pacote] || []).reduce((acc, item) => {
                return acc + (item.incluido ? (parseFloat(String(item.valor || 0).replace(',', '.')) || 0) : 0);
            }, 0);
            this[totalKey] = Math.round((base + extras) * 100) / 100;
        },

        atualizarDadosServico(index) {
            const item = this.servicosSelecionados[index];
            const servico = this.catalogoServicos.find(s => s.id == item.id);
            if (servico) {
                // Seta o tipo baseado no padrão do catálogo
                item.tipo_cobranca = servico.periodicidade === 'pontual' ? 'pontual' : 'recorrente';
                
                if (item.tipo_cobranca === 'pontual') {
                    item.valor = parseFloat(servico.preco_venda_pontual || servico.preco_venda || 0);
                } else {
                    item.valor = parseFloat(servico.preco_venda || 0);
                }
            }
            this.recalcularTotal();
        },

        recalcularTotal() {
            const meses = parseInt(this.mesesContrato) || 1;

            this.servicosSelecionados.forEach(item => {
                const servico = this.catalogoServicos.find(s => s.id == item.id);
                const precoRecorrente = servico ? parseFloat(servico.preco_venda || 0) : 0;
                const freq = parseInt(item.frequencia) || 1;

                if (item.tipo_cobranca === 'pontual') {
                    if (freq > 1) {
                        item.valor_mensal = Math.round((precoRecorrente * freq) * 100) / 100;
                    } else {
                        item.valor_mensal = Math.round((parseFloat(item.valor) / meses) * 100) / 100;
                    }
                } else {
                    item.valor_mensal = Math.round(parseFloat(item.valor) * 100) / 100;
                }
            });

            const subRaw = this.servicosSelecionados.reduce((acc, curr) => acc + (curr.valor_mensal || 0), 0);
            this.valorSubtotal = Math.round(subRaw * 100) / 100;

            let desconto = 0;
            const sub = parseFloat(this.valorSubtotal || 0);
            const desc = parseFloat(this.descontoValor || 0);
            if (this.descontoTipo === 'porcentagem') desconto = sub * (desc / 100);
            else desconto = desc;

            const mensalFinal = Math.max(0, sub - desconto);
            this.valorTotal = Math.round(mensalFinal * meses * 100) / 100;
        },
        siteAdicionarParcela() {
            const n = this.siteParcelas.length + 1;
            this.siteParcelas.push({ n, label: 'Parcela ' + n, valor: 0, vencimento: '' });
            this.siteRecalcularTotal();
        },
        siteRemoverParcela(idx) {
            if (this.siteParcelas.length <= 1) return;
            this.siteParcelas.splice(idx, 1);
            this.siteParcelas.forEach((p,i)=> p.n = i+1);
            this.siteRecalcularTotal();
        },
        siteRecalcularParcelas() {
            if (this.sitePagamentoModelo === 'avista') {
                this.siteParcelas = [{ n: 1, label: 'À vista na aprovação', valor: parseFloat(this.siteValorTotal)||0, vencimento: 'na_aprovacao' }];
            } else if (this.siteParcelas.length === 0) {
                const half = Math.round(parseFloat(this.siteValorTotal||0)/2*100)/100;
                this.siteParcelas = [{ n: 1, label: 'Na aprovação', valor: half, vencimento: 'na_aprovacao' }, { n: 2, label: 'Na entrega / aprovação final', valor: Math.round((parseFloat(this.siteValorTotal||0)-half)*100)/100, vencimento: 'na_entrega' }];
            }
            this.siteRecalcularTotal();
        },
        siteRecalcularTotal() {
            const total = parseFloat(this.siteValorTotal)||0;
            const soma = this.siteParcelas.reduce((a,c)=> a + (parseFloat(c.valor)||0), 0);
            this.siteValorTotalFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(total);
            this.siteSomaParcelasFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(soma);
            this.siteParcelasOk = Math.abs(total - soma) < 0.01;
            // também alimenta valorTotal para backend marketing genérico
            this.valorTotal = total;
        }
    };
};
`;

  const domScript = `
// 2. Lógica de Envio e UI (DOM)
document.addEventListener('DOMContentLoaded', function() {
    const form = document.getElementById('formGerarProposta');
    const btnGerar = document.getElementById('btnGerar');
    const resultadoDiv = document.getElementById('resultadoProposta');
    const linkVisualizar = document.getElementById('linkVisualizar');
    const btnCopiarLink = document.getElementById('btnCopiarLink');
    let linkGerado = '';

    // Gestão de Clientes/Leads (Tradicional)
    const radiosModo = document.querySelectorAll('input[name="modo_cliente"]');
    const wrapperCadastrado = document.getElementById('wrapperClienteCadastrado');
    const wrapperLead = document.getElementById('wrapperNovoLead');
    const selectCliente = document.querySelector('select[name="cliente_id"]');
    const inputEmpresa = document.querySelector('input[name="empresa_nome"]');
    const inputResponsavel = document.querySelector('input[name="responsavel"]');

    radiosModo.forEach(radio => {
        radio.addEventListener('change', function() {
            const isCasamento = document.getElementById('tipoPropostaSelect')?.value === 'casamento';
            if (this.value === 'cadastrado') {
                wrapperCadastrado.classList.remove('hidden');
                wrapperLead.classList.add('hidden');
                if(selectCliente) selectCliente.required = true;
                if(inputEmpresa) inputEmpresa.required = false;
                if(inputResponsavel) inputResponsavel.required = false;
            } else {
                wrapperCadastrado.classList.add('hidden');
                wrapperLead.classList.remove('hidden');
                if(selectCliente) selectCliente.required = false;
                // Só torna obrigatório se não for casamento
                if(inputEmpresa) inputEmpresa.required = !isCasamento;
                if(inputResponsavel) inputResponsavel.required = !isCasamento;
            }
        });
    });

    // Iniciar com o modo correto
    const checkedRadio = document.querySelector('input[name="modo_cliente"]:checked');
    if (checkedRadio) checkedRadio.dispatchEvent(new Event('change'));

    // Reavaliar quando mudar o tipo
    const selectTipo = document.getElementById('tipoPropostaSelect');
    const selectClienteFiltro = document.getElementById('cliente_id');
    const selectClienteCasamento = document.getElementById('cliente_id_casamento');
    const selectOportunidade = document.querySelector('select[name="oportunidade_id"]');

    function filterOportunidadesPorCliente(clienteId) {
        if (!selectOportunidade) return;
        selectOportunidade.querySelectorAll('option[data-cliente-id]').forEach(opt => {
            const optClient = opt.dataset.clienteId || '';
            if (!clienteId || clienteId === '' || opt.value === '' || optClient === '' || optClient === clienteId) {
                opt.hidden = false;
                opt.disabled = false;
            } else {
                opt.hidden = true;
                opt.disabled = true;
            }
        });
        if (selectOportunidade.value && selectOportunidade.selectedOptions[0].disabled) {
            selectOportunidade.value = '';
        }
    }

    if (selectClienteFiltro) {
        selectClienteFiltro.addEventListener('change', () => filterOportunidadesPorCliente(selectClienteFiltro.value));
    }
    if (selectClienteCasamento) {
        selectClienteCasamento.addEventListener('change', () => filterOportunidadesPorCliente(selectClienteCasamento.value));
    }

    if (selectTipo) {
        selectTipo.addEventListener('change', () => {
            const checked = document.querySelector('input[name="modo_cliente"]:checked');
            if (checked) checked.dispatchEvent(new Event('change'));
            filterOportunidadesPorCliente((selectClienteFiltro && selectClienteFiltro.value) || (selectClienteCasamento && selectClienteCasamento.value) || '');
        });
    }

    filterOportunidadesPorCliente((selectClienteFiltro && selectClienteFiltro.value) || (selectClienteCasamento && selectClienteCasamento.value) || '');

    form.addEventListener('submit', async function(e) {
        e.preventDefault();
        
        btnGerar.disabled = true;
        btnGerar.innerHTML = '<i class="w-4 h-4 animate-spin"></i> Processando IA...';
        
        const formData = new FormData(form);
        
        try {
            const response = await fetch('/api/propostas/gerar', {
                method: 'POST',
                body: formData
            });
            
            const responseText = await response.text();
            let result;
            try {
                result = JSON.parse(responseText);
            } catch (e) {
                console.error('Erro ao processar JSON:', responseText);
                throw new Error('Resposta inválida do servidor.');
            }
            
            if (result.success) {
                const baseUrl = window.location.origin + window.location.pathname.split('/gerenciamento/')[0];
                linkGerado = baseUrl + '/p/' + result.slug;
                linkVisualizar.href = linkGerado;
                resultadoDiv.classList.remove('hidden');
                resultadoDiv.scrollIntoView({ behavior: 'smooth' });
            } else {
                alert('Erro: ' + (result.erro || result.error || 'Falha ao gerar proposta.'));
            }
        } catch (error) {
            console.error(error);
            alert('Erro na comunicação com o servidor.');
        } finally {
            btnGerar.disabled = false;
            btnGerar.innerHTML = '<i data-lucide="sparkles" class="w-5 h-5 text-zinc-500 group-hover:text-zinc-900 transition-colors"></i> Gerar Proposta Web';
            if (window.lucide) lucide.createIcons();
        }
    });

    const btnWhatsApp = document.getElementById('btnWhatsApp');
    btnWhatsApp.addEventListener('click', function() {
        const whats = document.querySelector('input[name="whatsapp"]').value.replace(/\\D/g, '');
        const responsavel = document.querySelector('input[name="responsavel"]')?.value || '';
        
        if (!whats) {
            alert('Por favor, preencha o número de WhatsApp do cliente.');
            return;
        }

        const primeiroNome = responsavel ? responsavel.split(' ')[0] : '';
        const saudacao = primeiroNome ? 'Olá, ' + primeiroNome + '!' : 'Olá!';
        
        const texto = encodeURIComponent(saudacao + ' Preparei a sua proposta personalizada. Você pode acessar os detalhes por este link:\\n\\n' + linkGerado);
        window.open('https://wa.me/55' + whats + '?text=' + texto, '_blank');
    });

    btnCopiarLink.addEventListener('click', function() {
        navigator.clipboard.writeText(linkGerado).then(() => {
            const originalText = this.innerHTML;
            this.innerHTML = '<i data-lucide="check" class="w-4 h-4"></i> Copiado!';
            setTimeout(() => {
                this.innerHTML = originalText;
                if (window.lucide) lucide.createIcons();
            }, 2000);
        });
    });
});
`;

  return {
    title: 'Nova Proposta',
    style,
    html,
    scripts: [alpineScript, domScript],
  };
}