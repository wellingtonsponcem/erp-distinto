import React, { useEffect, useMemo, useState } from 'react';

// Cobrança do contrato pelo Mercado Pago: monta as parcelas (sinal + saldo) e depois acompanha cada uma.

type Forma = 'boleto' | 'pix' | 'cartao';
interface Parcela {
  valor: string;
  vencimento: string;
  forma: Forma;
}

const FORMAS: { v: Forma; t: string }[] = [
  { v: 'boleto', t: 'Boleto' },
  { v: 'pix', t: 'PIX' },
  { v: 'cartao', t: 'Cartão (link)' },
];

const hoje = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const somarDias = (ymd: string, d: number) => {
  const x = new Date(`${ymd}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + d);
  return x.toISOString().slice(0, 10);
};
const somarMeses = (ymd: string, m: number) => {
  const [a, mes, dia] = ymd.split('-').map(Number);
  const x = new Date(Date.UTC(a, mes - 1 + m, 1, 12));
  const ultimo = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0, 12)).getUTCDate();
  x.setUTCDate(Math.min(dia, ultimo));
  return x.toISOString().slice(0, 10);
};
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (v: any) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—');
const num = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.')) || 0;
const fmt = (v: number) => v.toFixed(2).replace('.', ',');

async function post(body: any) {
  const res = await fetch('/api/comercial/contratos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let data: any = {};
  try {
    data = await res.json();
  } catch {}
  return { ok: res.ok, data };
}

const input =
  'w-full px-3 py-2 border border-gray-200 rounded-xl text-xs text-gray-900 focus:ring-2 focus:ring-black outline-none bg-white';
const rotulo = 'block text-[10px] font-bold uppercase text-gray-600 mb-1';

export default function CobrancaContratoModal({ contrato, onClose, onChanged }: { contrato: any; onClose: () => void; onChanged: () => void }) {
  const [parcelasExistentes, setParcelasExistentes] = useState<any[] | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState('');
  const [erro, setErro] = useState('');

  const total = Number(contrato.valor_total || 0);
  const pagadorSalvo = contrato.dados?.pagador || {};
  const [pagador, setPagador] = useState({
    nome: pagadorSalvo.nome || contrato.cliente_nome || '',
    email: pagadorSalvo.email || contrato.cliente_email || '',
    cpf_cnpj: pagadorSalvo.cpf_cnpj || contrato.cliente_cpf_cnpj || '',
    cep: pagadorSalvo.cep || '',
    rua: pagadorSalvo.rua || '',
    numero: pagadorSalvo.numero || '',
    bairro: pagadorSalvo.bairro || '',
    cidade: pagadorSalvo.cidade || '',
    uf: pagadorSalvo.uf || '',
  });

  // Divisão sugerida: sinal + saldo em parcelas mensais
  const [sinalPct, setSinalPct] = useState('30');
  const [qtdSaldo, setQtdSaldo] = useState('1');
  const [vencSinal, setVencSinal] = useState(somarDias(hoje(), 3));
  const [vencSaldo, setVencSaldo] = useState(somarMeses(hoje(), 1));
  const [formaPadrao, setFormaPadrao] = useState<Forma>('boleto');
  const [parcelas, setParcelas] = useState<Parcela[]>([]);

  const montar = () => {
    const pct = Math.min(100, Math.max(0, num(sinalPct)));
    const n = Math.max(0, Math.min(35, Math.round(num(qtdSaldo))));
    const sinal = Math.round(total * pct) / 100;
    const saldo = Math.round((total - sinal) * 100) / 100;
    const lista: Parcela[] = [];
    if (sinal > 0) lista.push({ valor: fmt(sinal), vencimento: vencSinal, forma: formaPadrao });
    if (saldo > 0 && n > 0) {
      const base = Math.floor((saldo / n) * 100) / 100;
      for (let i = 0; i < n; i++) {
        const v = i === n - 1 ? Math.round((saldo - base * (n - 1)) * 100) / 100 : base;
        lista.push({ valor: fmt(v), vencimento: somarMeses(vencSaldo, i), forma: formaPadrao });
      }
    }
    if (!lista.length) lista.push({ valor: fmt(total), vencimento: vencSinal, forma: formaPadrao });
    setParcelas(lista);
  };

  const carregar = async () => {
    setCarregando(true);
    const r = await post({ action: 'cobrancas', id: contrato.id });
    setParcelasExistentes(r.ok ? r.data.parcelas || [] : []);
    setCarregando(false);
  };

  useEffect(() => {
    carregar();
    // Contrato com parcelas previstas: começa por elas; senão, pela divisão sugerida
    const previstas = Array.isArray(contrato.dados?.parcelas_previstas) ? contrato.dados.parcelas_previstas : [];
    if (previstas.length) setParcelas(previstas.map((p: any) => ({ valor: fmt(Number(p.valor) || 0), vencimento: String(p.vencimento || ''), forma: (p.forma || 'pix') as Forma })));
    else montar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const soma = useMemo(() => parcelas.reduce((a, p) => a + num(p.valor), 0), [parcelas]);
  const precisaEndereco = parcelas.some((p) => p.forma === 'boleto');

  const gerar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    if (Math.abs(soma - total) > 0.01 && !confirm(`A soma das parcelas (${brl(soma)}) é diferente do valor do contrato (${brl(total)}). Continuar?`)) return;
    setOcupado('gerar');
    const r = await post({
      action: 'gerar_cobranca',
      id: contrato.id,
      pagador,
      parcelas: parcelas.map((p) => ({ valor: num(p.valor), vencimento: p.vencimento, forma: p.forma })),
    });
    setOcupado('');
    if (!r.ok) return setErro(r.data?.erro || 'Erro ao gerar a cobrança.');
    alert(r.data?.mensagem || 'Cobrança criada.');
    onChanged();
    carregar();
  };

  const acaoParcela = async (body: any, chave: string) => {
    setErro('');
    setOcupado(chave);
    const r = await post(body);
    setOcupado('');
    if (!r.ok) setErro(r.data?.erro || 'Erro ao processar a parcela.');
    carregar();
  };

  const refazer = (p: any) => {
    const novo = prompt('Novo vencimento (AAAA-MM-DD). A cobrança atual será cancelada no Mercado Pago.', String(p.vencimento).slice(0, 10) < hoje() ? somarDias(hoje(), 3) : String(p.vencimento).slice(0, 10));
    if (!novo) return;
    acaoParcela({ action: 'refazer_parcela', lancamento_id: p.id, vencimento: novo }, `refazer-${p.id}`);
  };

  const copiar = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      alert('Código copiado.');
    } catch {
      prompt('Copie o código:', texto);
    }
  };

  const situacao = (p: any) => {
    if (p.status === 'pago') return { t: `Pago em ${dataBR(p.data_pagamento)}`, c: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    if (p.gateway_status === 'expirado') return { t: 'Cobrança expirada', c: 'bg-red-50 text-red-700 border-red-200' };
    if (p.gateway_status === 'cancelado') return { t: 'Cobrança cancelada', c: 'bg-red-50 text-red-700 border-red-200' };
    if (p.gateway_erro && !p.gateway_order_id) return { t: 'Falha ao gerar', c: 'bg-red-50 text-red-700 border-red-200' };
    if (p.gateway_order_id) return { t: 'Aguardando pagamento', c: 'bg-amber-50 text-amber-700 border-amber-200' };
    return { t: 'Gera perto do vencimento', c: 'bg-gray-50 text-gray-600 border-gray-200' };
  };

  const set = (k: keyof typeof pagador) => (e: React.ChangeEvent<HTMLInputElement>) => setPagador({ ...pagador, [k]: e.target.value });

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
      <div className="bg-white border border-gray-200 rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl space-y-4 text-gray-900">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <h3 className="font-bold text-base flex items-center space-x-2">
            <span className="material-symbols-outlined text-sky-600">account_balance_wallet</span>
            <span>Cobrança pelo Mercado Pago</span>
          </h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Fechar">
            <span className="material-symbols-outlined leading-none">close</span>
          </button>
        </div>

        <div>
          <div className="text-xs font-bold">{contrato.titulo}</div>
          <div className="text-xs font-mono text-sky-700 font-bold mt-0.5">{brl(total)}</div>
          {contrato.dados?.finpo_sync && (
            <div className={`text-[10px] mt-1 ${contrato.dados.finpo_sync.ok ? 'text-gray-500' : 'text-red-600 font-bold'}`}>
              FinPo: {contrato.dados.finpo_sync.ok ? 'atualizado' : `último envio falhou (${contrato.dados.finpo_sync.erro || 'erro'})`} em{' '}
              {new Date(contrato.dados.finpo_sync.em).toLocaleString('pt-BR')}
            </div>
          )}
        </div>

        {erro && <div className="text-xs bg-red-50 border border-red-200 text-red-700 rounded-xl px-3 py-2">{erro}</div>}

        {carregando ? (
          <div className="text-xs text-gray-500">Carregando…</div>
        ) : parcelasExistentes && parcelasExistentes.length > 0 ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-gray-600">
                As cobranças são geradas e enviadas automaticamente até 10 dias antes de cada vencimento.
              </p>
              <button
                type="button"
                disabled={!!ocupado}
                onClick={() => acaoParcela({ action: 'conferir_cobrancas' }, 'conferir')}
                className="px-3 py-1.5 text-[11px] font-bold border border-gray-200 rounded-lg hover:bg-gray-50"
              >
                {ocupado === 'conferir' ? 'Conferindo…' : 'Conferir pagamentos'}
              </button>
            </div>
            <div className="border border-gray-100 rounded-xl divide-y divide-gray-100">
              {parcelasExistentes.map((p) => {
                const s = situacao(p);
                return (
                  <div key={p.id} className="p-3 text-xs flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="min-w-[140px] font-bold">{p.descricao?.split(' - ')[0]}</div>
                    <div className="font-mono">{brl(Number(p.valor))}</div>
                    <div>vence {dataBR(p.vencimento)}</div>
                    <div className="uppercase text-[10px] text-gray-500">{FORMAS.find((f) => f.v === p.forma_cobranca)?.t}</div>
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${s.c}`}>{s.t}</span>
                    <div className="flex gap-2 ml-auto">
                      {p.gateway_url && p.status !== 'pago' && (
                        <a href={p.gateway_url} target="_blank" rel="noreferrer" className="px-2 py-1 border border-gray-200 rounded-lg font-bold hover:bg-gray-50">
                          Abrir
                        </a>
                      )}
                      {p.gateway_codigo && p.status !== 'pago' && (
                        <button type="button" onClick={() => copiar(p.gateway_codigo)} className="px-2 py-1 border border-gray-200 rounded-lg font-bold hover:bg-gray-50">
                          Copiar código
                        </button>
                      )}
                      {!p.gateway_order_id && p.status !== 'pago' && (
                        <button
                          type="button"
                          disabled={!!ocupado}
                          onClick={() => acaoParcela({ action: 'emitir_parcela', lancamento_id: p.id }, `emitir-${p.id}`)}
                          className="px-2 py-1 bg-sky-600 text-white rounded-lg font-bold hover:bg-sky-700"
                        >
                          {ocupado === `emitir-${p.id}` ? 'Gerando…' : 'Gerar agora'}
                        </button>
                      )}
                      {p.gateway_order_id && p.status !== 'pago' && (
                        <button type="button" disabled={!!ocupado} onClick={() => refazer(p)} className="px-2 py-1 border border-gray-200 rounded-lg font-bold hover:bg-gray-50">
                          {ocupado === `refazer-${p.id}` ? 'Refazendo…' : 'Nova cobrança'}
                        </button>
                      )}
                    </div>
                    {p.gateway_erro && p.status !== 'pago' && <div className="w-full text-[10px] text-red-600">{p.gateway_erro}</div>}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <form onSubmit={gerar} className="space-y-5">
            <section className="space-y-3">
              <h4 className="text-[11px] font-bold uppercase text-gray-500">Pagador</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className={rotulo}>Nome</label>
                  <input required className={input} value={pagador.nome} onChange={set('nome')} />
                </div>
                <div>
                  <label className={rotulo}>CPF/CNPJ</label>
                  <input className={input} value={pagador.cpf_cnpj} onChange={set('cpf_cnpj')} required={precisaEndereco} />
                </div>
                <div className="sm:col-span-3">
                  <label className={rotulo}>E-mail (recebe as cobranças)</label>
                  <input required type="email" className={input} value={pagador.email} onChange={set('email')} />
                </div>
              </div>
              {precisaEndereco && (
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                  <div className="col-span-1 sm:col-span-2">
                    <label className={rotulo}>CEP</label>
                    <input required className={input} value={pagador.cep} onChange={set('cep')} />
                  </div>
                  <div className="col-span-1 sm:col-span-3">
                    <label className={rotulo}>Rua</label>
                    <input required className={input} value={pagador.rua} onChange={set('rua')} />
                  </div>
                  <div>
                    <label className={rotulo}>Número</label>
                    <input className={input} value={pagador.numero} onChange={set('numero')} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={rotulo}>Bairro</label>
                    <input required className={input} value={pagador.bairro} onChange={set('bairro')} />
                  </div>
                  <div className="sm:col-span-3">
                    <label className={rotulo}>Cidade</label>
                    <input required className={input} value={pagador.cidade} onChange={set('cidade')} />
                  </div>
                  <div>
                    <label className={rotulo}>UF</label>
                    <input required maxLength={2} className={input} value={pagador.uf} onChange={set('uf')} />
                  </div>
                </div>
              )}
            </section>

            <section className="space-y-3">
              <h4 className="text-[11px] font-bold uppercase text-gray-500">Divisão</h4>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 items-end">
                <div>
                  <label className={rotulo}>Sinal (%)</label>
                  <input className={input} value={sinalPct} onChange={(e) => setSinalPct(e.target.value)} />
                </div>
                <div>
                  <label className={rotulo}>Vence o sinal</label>
                  <input type="date" className={input} value={vencSinal} onChange={(e) => setVencSinal(e.target.value)} />
                </div>
                <div>
                  <label className={rotulo}>Parcelas do saldo</label>
                  <input className={input} value={qtdSaldo} onChange={(e) => setQtdSaldo(e.target.value)} />
                </div>
                <div>
                  <label className={rotulo}>1ª do saldo</label>
                  <input type="date" className={input} value={vencSaldo} onChange={(e) => setVencSaldo(e.target.value)} />
                </div>
                <div>
                  <label className={rotulo}>Forma</label>
                  <select className={input} value={formaPadrao} onChange={(e) => setFormaPadrao(e.target.value as Forma)}>
                    {FORMAS.map((f) => (
                      <option key={f.v} value={f.v}>
                        {f.t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button type="button" onClick={montar} className="px-3 py-1.5 text-[11px] font-bold border border-gray-200 rounded-lg hover:bg-gray-50">
                Montar parcelas
              </button>

              <div className="border border-gray-100 rounded-xl divide-y divide-gray-100">
                {parcelas.map((p, i) => (
                  <div key={i} className="p-2 grid grid-cols-12 gap-2 items-center text-xs">
                    <div className="col-span-12 sm:col-span-2 font-bold">{i === 0 && parcelas.length > 1 ? 'Sinal' : `Parcela ${i + 1}`}</div>
                    <input
                      className={`${input} col-span-4 sm:col-span-3`}
                      value={p.valor}
                      onChange={(e) => setParcelas(parcelas.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)))}
                    />
                    <input
                      type="date"
                      className={`${input} col-span-4 sm:col-span-3`}
                      value={p.vencimento}
                      onChange={(e) => setParcelas(parcelas.map((x, j) => (j === i ? { ...x, vencimento: e.target.value } : x)))}
                    />
                    <select
                      className={`${input} col-span-3 sm:col-span-3`}
                      value={p.forma}
                      onChange={(e) => setParcelas(parcelas.map((x, j) => (j === i ? { ...x, forma: e.target.value as Forma } : x)))}
                    >
                      {FORMAS.map((f) => (
                        <option key={f.v} value={f.v}>
                          {f.t}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label="Remover parcela"
                      onClick={() => setParcelas(parcelas.filter((_, j) => j !== i))}
                      className="col-span-1 text-gray-400 hover:text-red-600"
                    >
                      <span className="material-symbols-outlined text-base leading-none">delete</span>
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => setParcelas([...parcelas, { valor: '0,00', vencimento: somarMeses(parcelas[parcelas.length - 1]?.vencimento || hoje(), 1), forma: formaPadrao }])}
                  className="font-bold text-sky-700 hover:underline"
                >
                  + Adicionar parcela
                </button>
                <span className={Math.abs(soma - total) > 0.01 ? 'text-red-600 font-bold' : 'text-gray-600'}>
                  Soma: {brl(soma)} {Math.abs(soma - total) > 0.01 ? `(contrato: ${brl(total)})` : ''}
                </span>
              </div>
              <p className="text-[11px] text-gray-500">
                As parcelas que vencem nos próximos 10 dias são geradas agora; as demais, automaticamente perto do vencimento. O boleto aceita no máximo cerca de 1 mês de prazo.
              </p>
            </section>

            <div className="pt-3 flex justify-end space-x-2 border-t border-gray-100">
              <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl">
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!!ocupado || parcelas.length === 0}
                className="px-5 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition shadow-md"
              >
                {ocupado === 'gerar' ? 'Gerando…' : 'Criar parcelas e gerar cobranças'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
