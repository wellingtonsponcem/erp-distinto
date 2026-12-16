import { NextApiRequest, NextApiResponse } from 'next';
import { requireAuth } from '@/lib/helpers';
import { query, queryOne } from '@/lib/db';
import { generateId } from '@/lib/helpers';
import { assinafyService } from '@/lib/assinafy';
import { renderContractForRow, gerarNumeroContrato } from '@/lib/contract-template';
import { mercadoPagoConfigurado } from '@/lib/mercadopago';
import { sincronizarContratoFinpo } from '@/lib/finpo';
import {
  validarParcelas,
  criarParcelasContrato,
  emitirCobrancasPendentes,
  prepararNovaCobranca,
  conferirCobrancasAbertas,
} from '@/lib/cobrancas';

export default requireAuth(async (req: NextApiRequest, res: NextApiResponse, user) => {
  const method = req.method;

  if (method === 'GET') {
    try {
      const { id } = req.query;

      if (id) {
        const r: any = await queryOne(`
          SELECT c.*, p.slug as proposta_slug, p.titulo as proposta_titulo
          FROM contratos c
          LEFT JOIN propostas p ON c.proposta_id = p.id
          WHERE c.id = ? LIMIT 1
        `, [String(id)]);

        if (!r) return res.status(404).json({ erro: 'Contrato não encontrado' });

        let dadosParsed: any = {};
        try {
          dadosParsed = typeof r.dados_json === 'string' ? JSON.parse(r.dados_json) : (r.dados_json || {});
        } catch (e) {}

        const clienteNome = r.cliente_nome || r.cliente || 'Cliente Contratante';
        const valTotalNum = parseFloat(r.valor_total || r.valor || 0);
        const statusNorm = r.status === 'pendente_assinatura' ? 'pendente' : (r.status || 'rascunho');

        if (!dadosParsed.contrato_texto) {
          dadosParsed.contrato_texto = await renderContractForRow(r, dadosParsed);
        }

        return res.status(200).json({
          id: r.id,
          proposta_id: r.proposta_id || null,
          proposta_slug: r.proposta_slug || null,
          proposta_titulo: r.proposta_titulo || null,
          cliente_id: r.cliente_id || null,
          titulo: r.titulo || `Contrato - ${clienteNome}`,
          cliente_nome: clienteNome,
          cliente_cpf_cnpj: r.cliente_cpf_cnpj || dadosParsed.signatario_1?.cpf || '',
          cliente_email: r.cliente_email || dadosParsed.signatario_1?.email || '',
          cliente_telefone: r.cliente_telefone || dadosParsed.signatario_1?.telefone || '',
          valor_total: valTotalNum,
          status: statusNorm,
          assinafy_document_id: r.assinafy_document_id || r.documento_assinatura_id || null,
          assinafy_status: r.assinafy_status || null,
          link_assinatura: r.link_assinatura || dadosParsed.link_assinatura || null,
          asaas_cobranca_gerada: r.asaas_cobranca_gerada || 0,
          criado_em: r.criado_em || r.created_at,
          created_at: r.criado_em || r.created_at,
          dados: dadosParsed,
        });
      }

      const rows = await query(`
        SELECT c.*, p.slug as proposta_slug, p.titulo as proposta_titulo
        FROM contratos c
        LEFT JOIN propostas p ON c.proposta_id = p.id
        ORDER BY c.id DESC
      `);

      const formatados = rows.map((r: any) => {
        let dadosParsed: any = {};
        try {
          dadosParsed = typeof r.dados_json === 'string' ? JSON.parse(r.dados_json) : (r.dados_json || {});
        } catch (e) {}

        const clienteNome = r.cliente_nome || r.cliente || 'Cliente Contratante';
        const dataCriacao = r.criado_em || r.created_at;
        const valTotalNum = parseFloat(r.valor_total || r.valor || 0);

        // Remover contrato_texto pesado da listagem para carregamento ultra-rápido
        const { contrato_texto, ...dadosLeves } = dadosParsed;

        return {
          id: r.id,
          proposta_id: r.proposta_id || null,
          proposta_slug: r.proposta_slug || null,
          proposta_titulo: r.proposta_titulo || null,
          cliente_id: r.cliente_id || null,
          titulo: r.titulo || `Contrato - ${clienteNome}`,
          cliente_nome: clienteNome,
          cliente_cpf_cnpj: r.cliente_cpf_cnpj || dadosParsed.signatario_1?.cpf || '',
          cliente_email: r.cliente_email || dadosParsed.signatario_1?.email || '',
          cliente_telefone: r.cliente_telefone || dadosParsed.signatario_1?.telefone || '',
          valor_total: valTotalNum,
          status: r.status === 'pendente_assinatura' ? 'pendente' : (r.status || 'rascunho'),
          assinafy_document_id: r.assinafy_document_id || r.documento_assinatura_id || null,
          assinafy_status: r.assinafy_status || null,
          link_assinatura: r.link_assinatura || dadosParsed.link_assinatura || null,
          asaas_cobranca_gerada: r.asaas_cobranca_gerada || 0,
          criado_em: dataCriacao,
          created_at: dataCriacao,
          dados: dadosLeves,
        };
      });

      return res.status(200).json(formatados);
    } catch (err: any) {
      console.error('Erro ao buscar contratos:', err);
      return res.status(500).json({ erro: err.message });
    }
  }

  if (method === 'POST') {
    try {
      const { action } = req.body || {};

      // AÇÃO 1: CLONAR CONTRATO
      if (action === 'clonar') {
        const { id } = req.body;
        if (!id) return res.status(422).json({ erro: 'ID do contrato original é obrigatório' });

        const original = await queryOne('SELECT * FROM contratos WHERE id = ? LIMIT 1', [id]);
        if (!original) return res.status(404).json({ erro: 'Contrato original não encontrado' });

        const novoId = generateId();
        const novoTitulo = `${original.titulo || 'Contrato'} - Cópia`;

        let dadosCopia: any = {};
        try {
          dadosCopia = typeof original.dados_json === 'string' ? JSON.parse(original.dados_json) : (original.dados_json || {});
        } catch (e) {}
        delete dadosCopia.contrato_texto;
        dadosCopia.numero_contrato = gerarNumeroContrato();
        dadosCopia.contrato_texto = await renderContractForRow({ ...original, id: novoId, titulo: novoTitulo, criado_em: new Date() }, dadosCopia);

        await query(
          `INSERT INTO contratos (
            id, proposta_id, cliente_id, titulo, cliente_nome, cliente_cpf_cnpj, cliente_email, cliente_telefone, valor_total, status, dados_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'rascunho', ?)`,
          [
            novoId,
            original.proposta_id || null,
            original.cliente_id || null,
            novoTitulo,
            original.cliente_nome || 'Cliente Contratante',
            original.cliente_cpf_cnpj || '',
            original.cliente_email || '',
            original.cliente_telefone || '',
            original.valor_total || 0,
            JSON.stringify(dadosCopia)
          ]
        );

        return res.status(201).json({ ok: true, id: novoId, mensagem: 'Contrato clonado com sucesso!' });
      }

      // AÇÃO 2: REVERTER PARA RASCUNHO (RESETAR)
      if (action === 'resetar') {
        const { id } = req.body;
        if (!id) return res.status(422).json({ erro: 'ID do contrato é obrigatório' });

        await query("UPDATE contratos SET status = 'rascunho' WHERE id = ?", [id]);
        return res.status(200).json({ ok: true, mensagem: 'Contrato revertido para Rascunho com sucesso!' });
      }

      // COBRANÇA (MERCADO PAGO): lista as parcelas do contrato
      if (action === 'cobrancas') {
        const { id } = req.body;
        if (!id) return res.status(422).json({ erro: 'ID do contrato é obrigatório' });
        const parcelas = await query<any>(
          `SELECT id, descricao, valor, valor_pago, vencimento, data_pagamento, status, forma_cobranca, parcela_atual, total_parcelas,
            gateway_order_id, gateway_url, gateway_codigo, gateway_status, gateway_expira_em, gateway_gerado_em, gateway_erro, cobranca_enviada_em
           FROM lancamentos WHERE contrato_id = ? AND gateway = 'mercadopago' ORDER BY parcela_atual`,
          [id]
        );
        return res.status(200).json({ ok: true, parcelas });
      }

      // COBRANÇA (MERCADO PAGO): cria as parcelas do contrato assinado e já gera as que vencem logo
      if (action === 'gerar_cobranca') {
        const { id, pagador, parcelas } = req.body;
        if (!id) return res.status(422).json({ erro: 'ID do contrato é obrigatório' });
        if (!mercadoPagoConfigurado()) return res.status(503).json({ erro: 'Mercado Pago não configurado (MERCADOPAGO_ACCESS_TOKEN).' });

        const contrato = await queryOne<any>('SELECT * FROM contratos WHERE id = ? LIMIT 1', [id]);
        if (!contrato) return res.status(404).json({ erro: 'Contrato não encontrado' });
        if (contrato.status !== 'assinado') return res.status(409).json({ erro: 'A cobrança só pode ser gerada para contrato assinado.' });

        const lista = (Array.isArray(parcelas) ? parcelas : []).map((p: any) => ({
          valor: Math.round(Number(p.valor) * 100) / 100,
          vencimento: String(p.vencimento || ''),
          forma: String(p.forma || 'boleto') as any,
        }));
        const erro = validarParcelas(lista, pagador);
        if (erro) return res.status(422).json({ erro });

        const existentes = await queryOne<any>(
          "SELECT COUNT(*) AS n FROM lancamentos WHERE contrato_id = ? AND gateway = 'mercadopago'",
          [id]
        );
        if (Number(existentes?.n || 0) > 0) {
          return res.status(409).json({ erro: 'Este contrato já tem parcelas de cobrança. Ajuste-as pela lista de parcelas.' });
        }

        let dadosC: any = {};
        try {
          dadosC = typeof contrato.dados_json === 'string' ? JSON.parse(contrato.dados_json) : (contrato.dados_json || {});
        } catch (e) {}
        dadosC.pagador = {
          nome: String(pagador.nome || '').trim(),
          email: String(pagador.email || '').trim(),
          cpf_cnpj: String(pagador.cpf_cnpj || '').replace(/\D/g, ''),
          cep: String(pagador.cep || '').replace(/\D/g, ''),
          rua: String(pagador.rua || '').trim(),
          numero: String(pagador.numero || '').trim(),
          bairro: String(pagador.bairro || '').trim(),
          cidade: String(pagador.cidade || '').trim(),
          uf: String(pagador.uf || '').trim().toUpperCase().slice(0, 2),
        };
        await query('UPDATE contratos SET dados_json = ?, asaas_cobranca_gerada = 1 WHERE id = ?', [JSON.stringify(dadosC), id]);
        // O lançamento genérico do contrato inteiro (criado ao marcar como assinado) é substituído pelas parcelas
        await query("DELETE FROM lancamentos WHERE id = ? AND status <> 'pago'", [`lanc_contrato_${id}`]);

        await criarParcelasContrato({ ...contrato, dados_json: JSON.stringify(dadosC) }, lista, user?.id);
        const emitidas = await emitirCobrancasPendentes({ contratoId: id });
        await sincronizarContratoFinpo(id);
        const falhas = emitidas.filter((e) => !e.ok);
        return res.status(201).json({
          ok: true,
          emitidas,
          mensagem:
            `${lista.length} parcela(s) criada(s). ${emitidas.filter((e) => e.ok).length} cobrança(s) gerada(s) agora; as demais serão geradas ` +
            `automaticamente perto do vencimento.` + (falhas.length ? ` ${falhas.length} falharam e serão tentadas de novo.` : ''),
        });
      }

      // COBRANÇA: gera agora a cobrança de uma parcela (sem esperar a rotina diária)
      if (action === 'emitir_parcela') {
        const { lancamento_id } = req.body;
        if (!lancamento_id) return res.status(422).json({ erro: 'Parcela não informada.' });
        const r = await emitirCobrancasPendentes({ lancamentoId: String(lancamento_id) });
        if (!r.length) return res.status(409).json({ erro: 'Parcela já tem cobrança, está paga ou atingiu o limite de tentativas.' });
        return r[0].ok ? res.status(200).json({ ok: true, ...r[0] }) : res.status(502).json({ erro: r[0].erro });
      }

      // COBRANÇA: descarta a cobrança atual da parcela (cancela no Mercado Pago) e gera outra
      if (action === 'refazer_parcela') {
        const { lancamento_id, vencimento, forma } = req.body;
        if (!lancamento_id) return res.status(422).json({ erro: 'Parcela não informada.' });
        if (vencimento && !/^\d{4}-\d{2}-\d{2}$/.test(vencimento)) return res.status(422).json({ erro: 'Vencimento inválido.' });
        if (forma && !['boleto', 'pix', 'cartao'].includes(forma)) return res.status(422).json({ erro: 'Forma inválida.' });
        try {
          await prepararNovaCobranca(String(lancamento_id), vencimento || undefined, forma || undefined);
        } catch (e: any) {
          return res.status(409).json({ erro: e.message });
        }
        const r = await emitirCobrancasPendentes({ lancamentoId: String(lancamento_id) });
        return r[0]?.ok ? res.status(200).json({ ok: true, ...r[0] }) : res.status(502).json({ erro: r[0]?.erro || 'Falha ao gerar a nova cobrança.' });
      }

      // COBRANÇA: confere agora no Mercado Pago a situação das cobranças em aberto
      if (action === 'conferir_cobrancas') {
        return res.status(200).json({ ok: true, resultado: await conferirCobrancasAbertas() });
      }

      // Asaas foi descontinuado (dez/2026): cobrança agora é pelo Mercado Pago
      if (action === 'gerar_asaas') {
        return res.status(410).json({ ok: false, erro: 'O Asaas não é mais usado. Gere a cobrança pelo Mercado Pago.' });
      }

      // AÇÃO: SINCRONIZAR ANDAMENTO DAS ASSINATURAS COM O ASSINAFY
      // Sem id, sincroniza todos os contratos pendentes que têm documento no Assinafy
      if (action === 'sincronizar_assinafy') {
        const { id } = req.body;
        const alvos = id
          ? await query<any>('SELECT * FROM contratos WHERE id = ? AND assinafy_document_id IS NOT NULL', [id])
          : await query<any>("SELECT * FROM contratos WHERE assinafy_document_id IS NOT NULL AND status IN ('pendente', 'pendente_assinatura')");

        const resultado: any[] = [];
        for (const c of alvos) {
          try {
            const doc = await assinafyService.getDocument(c.assinafy_document_id);
            const signers: any[] = doc.assignment?.signers || [];
            if (signers.length === 0) continue;

            let dadosC: any = {};
            try {
              dadosC = typeof c.dados_json === 'string' ? JSON.parse(c.dados_json) : (c.dados_json || {});
            } catch (e) {}

            dadosC.assinafy_assinaturas = {
              total: signers.length,
              assinadas: signers.filter((s) => s.completed).length,
              signatarios: signers.map((s) => ({ nome: s.full_name, email: s.email, etapa: s.step, assinou: Boolean(s.completed) })),
              status_documento: doc.status,
              recusado_por: doc.declined_by || null,
              atualizado_em: new Date().toISOString(),
            };

            // Todos assinaram: marca como assinado sem regenerar o texto (o UPDATE não toca em contrato_texto)
            const todosAssinaram = dadosC.assinafy_assinaturas.assinadas === signers.length;
            const statusNormalizadoAtual = c.status === 'pendente_assinatura' ? 'pendente' : c.status;
            const novoStatus = todosAssinaram ? 'assinado' : statusNormalizadoAtual;

            await query(
              'UPDATE contratos SET status = ?, assinafy_status = ?, dados_json = ? WHERE id = ?',
              [novoStatus, doc.status, JSON.stringify(dadosC), c.id]
            );
            resultado.push({ id: c.id, status: novoStatus, assinafy_assinaturas: dadosC.assinafy_assinaturas });
          } catch (e: any) {
            resultado.push({ id: c.id, erro: e.message });
          }
        }

        return res.status(200).json({ ok: true, contratos: resultado });
      }

      // AÇÃO 4: ENVIAR PARA ASSINATURA ELETRÔNICA (DESABILITADA ATÉ FASE 1 — NÃO SIMULAR ENVIO)
      if (action === 'enviar_assinatura') {
        return res.status(501).json({
          ok: false,
          disabled: true,
          erro: 'O envio para assinatura eletrônica está temporariamente desabilitado até a integração real com a Assinafy (Fase 1).',
        });
      }

      // AÇÃO PADRÃO: CRIAR NOVO CONTRATO
      const {
        proposta_id,
        cliente_id,
        titulo,
        cliente_nome,
        cliente_cpf_cnpj,
        cliente_email,
        cliente_telefone,
        valor_total,
        status,
        dados
      } = req.body || {};

      if (!titulo && !cliente_nome) {
        return res.status(422).json({ erro: 'Título ou Nome do Cliente é obrigatório' });
      }

      const id = generateId();
      const valNum = parseFloat(valor_total || 0);
      const titleFinal = titulo || `Contrato de Prestação de Serviços - ${cliente_nome || 'Cliente'}`;

      let dadosObj = typeof dados === 'object' ? { ...dados } : {};
      if (!dadosObj.numero_contrato) dadosObj.numero_contrato = gerarNumeroContrato();
      if (!dadosObj.contrato_texto) {
        dadosObj.contrato_texto = await renderContractForRow({ id, titulo: titleFinal, cliente_nome: cliente_nome || 'Cliente Contratante', cliente_cpf_cnpj, cliente_email, cliente_telefone, valor_total: valNum }, dadosObj);
      }

      const dadosJson = JSON.stringify(dadosObj);
      const statusNorm = status === 'pendente_assinatura' ? 'pendente' : (status || 'rascunho');

      await query(
        `INSERT INTO contratos (
          id, proposta_id, cliente_id, titulo, cliente_nome, cliente_cpf_cnpj, cliente_email, cliente_telefone, valor_total, status, dados_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          proposta_id || null,
          cliente_id || null,
          titleFinal,
          cliente_nome || 'Cliente Contratante',
          cliente_cpf_cnpj || '',
          cliente_email || '',
          cliente_telefone || '',
          valNum,
          statusNorm,
          dadosJson
        ]
      );

      if (statusNorm === 'assinado' || statusNorm === 'aceita') {
        if (proposta_id) {
          try {
            await query(`UPDATE propostas SET status = 'aprovada' WHERE id = ?`, [proposta_id]);
          } catch (e) {}
        }
        if (valNum > 0) {
          try {
            const lancId = `lanc_contrato_${id}`;
            const hojeStr = new Date().toISOString().split('T')[0];
            await query(
              `INSERT INTO lancamentos (
                id, tipo, descricao, valor, valor_pago, categoria, cliente_fornecedor, vencimento, status, observacao
              ) VALUES (?, 'receber', ?, ?, 0.00, 'Serviços', ?, ?, 'pendente', ?)
              ON DUPLICATE KEY UPDATE valor = VALUES(valor)`,
              [lancId, `Contrato: ${titleFinal}`, valNum, cliente_nome || 'Cliente', hojeStr, `Ref. Contrato: ${id}`]
            );
            await sincronizarContratoFinpo(id);
          } catch (e) {}
        }
      }

      return res.status(201).json({ ok: true, id });
    } catch (err: any) {
      return res.status(500).json({ erro: err.message });
    }
  }

  if (method === 'PUT') {
    try {
      const {
        id,
        proposta_id,
        titulo,
        cliente_nome,
        cliente_cpf_cnpj,
        cliente_email,
        cliente_telefone,
        valor_total,
        status,
        dados,
        assinafy_document_id,
        assinafy_status,
      } = req.body || {};

      if (!id) return res.status(422).json({ erro: 'ID do contrato é obrigatório' });

      const atual = await queryOne<any>('SELECT * FROM contratos WHERE id = ? LIMIT 1', [id]);
      if (!atual) return res.status(404).json({ erro: 'Contrato não encontrado' });

      let dadosAtuais: any = {};
      try {
        dadosAtuais = typeof atual.dados_json === 'string' ? JSON.parse(atual.dados_json) : (atual.dados_json || {});
      } catch (e) {}

      const valNum = parseFloat(valor_total || 0);
      const statusBruto = status || atual.status || 'rascunho';
      const statusFinal = statusBruto === 'pendente_assinatura' ? 'pendente' : statusBruto;

      // Mescla com o que já está salvo: campos que a tela não envia (número, data, local, endereço, modelo...) não se perdem
      const { contrato_texto: _textoRecebido, ...dadosRecebidos } = typeof dados === 'object' && dados ? dados : ({} as any);
      const dadosObj: any = { ...dadosAtuais, ...dadosRecebidos };

      // Contrato assinado (ou sendo marcado como assinado) mantém exatamente o texto que foi assinado
      const congelado = (atual.status === 'assinado' || statusFinal === 'assinado') && dadosAtuais.contrato_texto;
      if (!congelado) {
        dadosObj.contrato_texto = await renderContractForRow({ id, titulo, cliente_nome, cliente_cpf_cnpj, cliente_email, cliente_telefone, valor_total: valNum, criado_em: atual.criado_em }, dadosObj);
      }

      const dadosJson = JSON.stringify(dadosObj);

      await query(
        `UPDATE contratos SET
          titulo = ?,
          cliente_nome = ?,
          cliente_cpf_cnpj = ?,
          cliente_email = ?,
          cliente_telefone = ?,
          valor_total = ?,
          status = ?,
          dados_json = ?,
          assinafy_document_id = COALESCE(?, assinafy_document_id),
          assinafy_status = COALESCE(?, assinafy_status)
        WHERE id = ?`,
        [
          titulo,
          cliente_nome,
          cliente_cpf_cnpj || '',
          cliente_email || '',
          cliente_telefone || '',
          valNum,
          statusFinal,
          dadosJson,
          assinafy_document_id || null,
          assinafy_status || null,
          id
        ]
      );

      if (statusFinal === 'assinado' || statusFinal === 'aceita') {
        const temParcelas = Number(atual.asaas_cobranca_gerada || 0) === 1;
        if (proposta_id) {
          try {
            await query(`UPDATE propostas SET status = 'aprovada' WHERE id = ?`, [proposta_id]);
          } catch (e) {}
        }
        if (valNum > 0 && !temParcelas) {
          try {
            const lancId = `lanc_contrato_${id}`;
            const hojeStr = new Date().toISOString().split('T')[0];
            await query(
              `INSERT INTO lancamentos (
                id, tipo, descricao, valor, valor_pago, categoria, cliente_fornecedor, vencimento, status, observacao
              ) VALUES (?, 'receber', ?, ?, 0.00, 'Serviços', ?, ?, 'pendente', ?)
              ON DUPLICATE KEY UPDATE valor = VALUES(valor)`,
              [lancId, `Contrato: ${titulo}`, valNum, cliente_nome || 'Cliente', hojeStr, `Ref. Contrato: ${id}`]
            );
            await sincronizarContratoFinpo(id);
          } catch (e) {}
        }
      }

      return res.status(200).json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ erro: err.message });
    }
  }

  if (method === 'DELETE') {
    try {
      const { id } = req.query;
      if (!id) return res.status(422).json({ erro: 'ID do contrato é obrigatório' });

      await query('DELETE FROM contratos WHERE id = ?', [id]);
      return res.status(200).json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ erro: err.message });
    }
  }

  return res.status(405).json({ erro: 'Método não permitido' });
});
