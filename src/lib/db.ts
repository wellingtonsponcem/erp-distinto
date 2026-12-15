import mysql from 'mysql2/promise';

let poolInstance: mysql.Pool | null = null;

export function getDbPool(): mysql.Pool {
  if (!poolInstance) {
    if (!process.env.MYSQL_HOST || !process.env.MYSQL_DATABASE || !process.env.MYSQL_USER || !process.env.MYSQL_PASSWORD) {
      throw new Error('MYSQL_* env vars missing — configure MYSQL_HOST, MYSQL_DATABASE, MYSQL_USER, MYSQL_PASSWORD');
    }
    const host = process.env.MYSQL_HOST;
    const port = parseInt(process.env.MYSQL_PORT || '3306');
    const database = process.env.MYSQL_DATABASE;
    const user = process.env.MYSQL_USER;
    const password = process.env.MYSQL_PASSWORD;

    poolInstance = mysql.createPool({
      host,
      port,
      database,
      user,
      password,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      connectTimeout: 10000,
      enableKeepAlive: true,
      keepAliveInitialDelay: 0,
      charset: 'utf8mb4',
      supportBigNumbers: true,
    });
  }

  return poolInstance;
}

export async function initTables() {
  const p = getDbPool();
  try {
    // 1. Users
    await p.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(64) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        senha VARCHAR(255) NOT NULL,
        nivel INT DEFAULT 0,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 2. Contas Bancarias
    await p.query(`
      CREATE TABLE IF NOT EXISTS contas_bancarias (
        id VARCHAR(64) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        banco VARCHAR(100),
        tipo VARCHAR(50) DEFAULT 'corrente',
        saldo DECIMAL(15,2) DEFAULT 0.00,
        saldo_inicial DECIMAL(15,2) DEFAULT 0.00,
        agencia VARCHAR(32),
        conta VARCHAR(32),
        cor VARCHAR(32) DEFAULT '#3b82f6',
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    try { await p.query(`ALTER TABLE contas_bancarias ADD COLUMN saldo_inicial DECIMAL(15,2) DEFAULT 0.00;`); } catch (e) {}
    try { await p.query(`ALTER TABLE contas_bancarias ADD COLUMN cor VARCHAR(32) DEFAULT '#3b82f6';`); } catch (e) {}

    // 3. Configuracao Empresa
    await p.query(`
      CREATE TABLE IF NOT EXISTS configuracao_empresa (
        id VARCHAR(64) PRIMARY KEY,
        nome_empresa VARCHAR(255) DEFAULT 'ERP Distinto',
        asaas_api_key TEXT,
        asaas_mode VARCHAR(32) DEFAULT 'prod',
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    try { await p.query(`ALTER TABLE configuracao_empresa ADD COLUMN nome_empresa VARCHAR(255) DEFAULT 'ERP Distinto';`); } catch (e) {}
    try { await p.query(`ALTER TABLE configuracao_empresa ADD COLUMN asaas_api_key TEXT;`); } catch (e) {}
    try { await p.query(`ALTER TABLE configuracao_empresa ADD COLUMN asaas_mode VARCHAR(32) DEFAULT 'prod';`); } catch (e) {}
    try { await p.query(`ALTER TABLE configuracao_empresa ADD COLUMN asaas_webhook_token TEXT;`); } catch (e) {}
    try { await p.query(`ALTER TABLE configuracao_empresa ADD COLUMN assinafy_api_key TEXT;`); } catch (e) {}
    try { await p.query(`ALTER TABLE configuracao_empresa ADD COLUMN assinafy_account_id VARCHAR(100);`); } catch (e) {}
    try { await p.query(`ALTER TABLE configuracao_empresa ADD COLUMN assinafy_mode VARCHAR(32) DEFAULT 'prod';`); } catch (e) {}
    try { await p.query(`ALTER TABLE configuracao_empresa ADD COLUMN assinafy_webhook_secret TEXT;`); } catch (e) {}

    // 4. Clientes
    await p.query(`
      CREATE TABLE IF NOT EXISTS clientes (
        id VARCHAR(64) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        email VARCHAR(255),
        cpf_cnpj VARCHAR(32),
        telefone VARCHAR(32),
        endereco TEXT,
        cidade VARCHAR(100),
        estado VARCHAR(10),
        cep VARCHAR(20),
        observacoes TEXT,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 5. Categorias
    await p.query(`
      CREATE TABLE IF NOT EXISTS categorias (
        id VARCHAR(64) PRIMARY KEY,
        nome VARCHAR(255) UNIQUE NOT NULL,
        cor VARCHAR(32) DEFAULT '#3b82f6',
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 6. Lancamentos
    await p.query(`
      CREATE TABLE IF NOT EXISTS lancamentos (
        id VARCHAR(64) PRIMARY KEY,
        tipo VARCHAR(20) NOT NULL,
        descricao VARCHAR(255) NOT NULL,
        valor DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        valor_pago DECIMAL(15,2) DEFAULT 0.00,
        categoria VARCHAR(100) DEFAULT 'Outros',
        cliente_fornecedor VARCHAR(255),
        vencimento DATE,
        data_pagamento DATE,
        status VARCHAR(32) DEFAULT 'pendente',
        modalidade VARCHAR(32) DEFAULT 'avista',
        total_parcelas INT DEFAULT 1,
        parcela_atual INT DEFAULT 1,
        lancamento_pai_id VARCHAR(64),
        frequencia VARCHAR(32),
        data_termino DATE,
        observacao TEXT,
        forma_pagamento VARCHAR(50),
        conta_id VARCHAR(64),
        conciliado INT DEFAULT 0,
        asaas_id VARCHAR(100),
        ofx_fitid VARCHAR(100),
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN valor_pago DECIMAL(15,2) DEFAULT 0.00;`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN categoria VARCHAR(100) DEFAULT 'Outros';`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN cliente_fornecedor VARCHAR(255);`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN vencimento DATE;`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN data_pagamento DATE;`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN status VARCHAR(32) DEFAULT 'pendente';`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN conta_id VARCHAR(64);`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN conciliado INT DEFAULT 0;`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN asaas_id VARCHAR(100);`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN asaas_payment_id VARCHAR(100);`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN forma_pagamento VARCHAR(50);`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN ofx_fitid VARCHAR(100);`); } catch (e) {}
    // Migração CRM — vínculos financeiros com cliente/fornecedor
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN cliente_id VARCHAR(32) NULL;`); } catch (e) {}
    try { await p.query(`ALTER TABLE lancamentos ADD COLUMN fornecedor_id VARCHAR(32) NULL;`); } catch (e) {}
    try { await p.query(`CREATE INDEX idx_lancamentos_cliente_id ON lancamentos (cliente_id);`); } catch (e) {}
    try { await p.query(`CREATE INDEX idx_lancamentos_fornecedor_id ON lancamentos (fornecedor_id);`); } catch (e) {}

    // 7. Pastas de Propostas
    await p.query(`
      CREATE TABLE IF NOT EXISTS pastas_propostas (
        id VARCHAR(64) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        cor VARCHAR(32) DEFAULT '#3b82f6',
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 8. Propostas Comerciais
    await p.query(`
      CREATE TABLE IF NOT EXISTS propostas (
        id VARCHAR(64) PRIMARY KEY,
        slug VARCHAR(255) UNIQUE,
        titulo VARCHAR(255) NOT NULL,
        tipo VARCHAR(50) DEFAULT 'casamento',
        cliente_id VARCHAR(64),
        cliente_nome VARCHAR(255),
        pasta_id VARCHAR(64),
        valor DECIMAL(15,2) DEFAULT 0.00,
        valor_total DECIMAL(15,2) DEFAULT 0.00,
        status VARCHAR(32) DEFAULT 'rascunho',
        dados_json LONGTEXT,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    try { await p.query(`ALTER TABLE propostas ADD COLUMN slug VARCHAR(255);`); } catch (e) {}
    try { await p.query(`ALTER TABLE propostas ADD COLUMN tipo VARCHAR(50) DEFAULT 'casamento';`); } catch (e) {}
    try { await p.query(`ALTER TABLE propostas ADD COLUMN cliente_id VARCHAR(64);`); } catch (e) {}
    try { await p.query(`ALTER TABLE propostas ADD COLUMN cliente_nome VARCHAR(255);`); } catch (e) {}
    try { await p.query(`ALTER TABLE propostas ADD COLUMN pasta_id VARCHAR(64);`); } catch (e) {}
    try { await p.query(`ALTER TABLE propostas ADD COLUMN dados_json LONGTEXT;`); } catch (e) {}
    try { await p.query(`ALTER TABLE propostas ADD COLUMN criado_em DATETIME DEFAULT CURRENT_TIMESTAMP;`); } catch (e) {}
    try { await p.query(`ALTER TABLE propostas ADD COLUMN valor_total DECIMAL(15,2) DEFAULT 0.00;`); } catch (e) {}
    // Migração CRM (antes só existia em setup/migration_crm.php — executada manualmente)
    try { await p.query(`ALTER TABLE propostas ADD COLUMN oportunidade_id VARCHAR(32) NULL;`); } catch (e) {}
    try { await p.query(`CREATE INDEX idx_propostas_cliente_id ON propostas (cliente_id);`); } catch (e) {}
    try { await p.query(`CREATE INDEX idx_propostas_oportunidade_id ON propostas (oportunidade_id);`); } catch (e) {}

    // 9. Contratos Comerciais
    await p.query(`
      CREATE TABLE IF NOT EXISTS contratos (
        id VARCHAR(64) PRIMARY KEY,
        proposta_id VARCHAR(64),
        cliente_id VARCHAR(64),
        titulo VARCHAR(255),
        descricao VARCHAR(500),
        cliente_nome VARCHAR(255),
        cliente_cpf_cnpj VARCHAR(32),
        cliente_email VARCHAR(255),
        cliente_telefone VARCHAR(32),
        valor DECIMAL(15,2) DEFAULT 0.00,
        valor_total DECIMAL(15,2) DEFAULT 0.00,
        status VARCHAR(32) DEFAULT 'rascunho',
        dados_json LONGTEXT,
        assinafy_document_id VARCHAR(100),
        assinafy_status VARCHAR(50),
        link_assinatura VARCHAR(255),
        asaas_cobranca_gerada INT DEFAULT 0,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    try { await p.query(`ALTER TABLE contratos ADD COLUMN proposta_id VARCHAR(64);`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN cliente_id VARCHAR(64);`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN titulo VARCHAR(255);`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN descricao VARCHAR(500);`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN cliente_nome VARCHAR(255);`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN cliente_cpf_cnpj VARCHAR(32);`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN cliente_email VARCHAR(255);`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN cliente_telefone VARCHAR(32);`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN valor_total DECIMAL(15,2) DEFAULT 0.00;`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN status VARCHAR(32) DEFAULT 'rascunho';`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN dados_json LONGTEXT;`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN assinafy_document_id VARCHAR(100);`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN assinafy_status VARCHAR(50);`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN link_assinatura VARCHAR(255);`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN asaas_cobranca_gerada INT DEFAULT 0;`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN criado_em DATETIME DEFAULT CURRENT_TIMESTAMP;`); } catch (e) {}
    try { await p.query(`ALTER TABLE contratos ADD COLUMN created_at DATETIME DEFAULT CURRENT_TIMESTAMP;`); } catch (e) {}
    // Unificação de domínio de status: pendente_assinatura -> pendente (Fase 0.4)
    try { await p.query(`UPDATE contratos SET status = 'pendente' WHERE status = 'pendente_assinatura';`); } catch (e) {}

    // 10. Modelos de Contrato (Templates de Documentos com Variaveis)
    await p.query(`
      CREATE TABLE IF NOT EXISTS modelos_contrato (
        id VARCHAR(64) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        tipo VARCHAR(50) DEFAULT 'casamento',
        conteudo_html LONGTEXT NOT NULL,
        padrao INT DEFAULT 0,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 11. Servicos / Tabela de Precos
    await p.query(`
      CREATE TABLE IF NOT EXISTS servicos (
        id VARCHAR(64) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        descricao TEXT,
        preco_venda DECIMAL(15,2) DEFAULT 0.00,
        preco_venda_pontual DECIMAL(15,2) DEFAULT 0.00,
        periodicidade VARCHAR(32) DEFAULT 'pontual',
        categoria VARCHAR(100) DEFAULT 'wedding',
        tipo VARCHAR(32) DEFAULT 'plano',
        subtitulo VARCHAR(255),
        beneficios_json LONGTEXT,
        condicoes_comerciais TEXT,
        ativo INT DEFAULT 1,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 12. Briefings Respostas (Respostas do Formulario Publico de Briefing Logistico + Vídeo Produtora)
    await p.query(`
      CREATE TABLE IF NOT EXISTS briefings_resposta (
        id VARCHAR(64) PRIMARY KEY,
        cliente_nome VARCHAR(255) NOT NULL,
        data_casamento DATE,
        dados_json LONGTEXT NOT NULL,
        status VARCHAR(32) DEFAULT 'novo',
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    // Migrações para briefing de vídeo (produtora / filmmaker) — reutiliza mesma tabela com filtro por tipo
    try { await p.query(`ALTER TABLE briefings_resposta ADD COLUMN tipo VARCHAR(32) DEFAULT 'casamento';`); } catch (e) {}
    try { await p.query(`ALTER TABLE briefings_resposta ADD COLUMN empresa VARCHAR(255);`); } catch (e) {}
    try { await p.query(`ALTER TABLE briefings_resposta ADD COLUMN cliente_id VARCHAR(64);`); } catch (e) {}
    try { await p.query(`ALTER TABLE briefings_resposta ADD INDEX idx_briefings_tipo (tipo);`); } catch (e) {}
    try { await p.query(`ALTER TABLE briefings_resposta ADD INDEX idx_briefings_empresa (empresa);`); } catch (e) {}
    // Backfill: registros antigos sem tipo ficam como 'casamento'
    try { await p.query(`UPDATE briefings_resposta SET tipo='casamento' WHERE tipo IS NULL OR tipo='';`); } catch (e) {}

    // 13. Orcamentos B2B (Orcamentos simples para clientes existentes)
    await p.query(`
      CREATE TABLE IF NOT EXISTS orcamentos_b2b (
        id VARCHAR(64) PRIMARY KEY,
        cliente_nome VARCHAR(255) NOT NULL,
        cliente_empresa VARCHAR(255),
        titulo VARCHAR(255) NOT NULL,
        slug VARCHAR(255) UNIQUE NOT NULL,
        status VARCHAR(32) DEFAULT 'rascunho',
        valor_total DECIMAL(15,2) DEFAULT 0.00,
        validade DATE,
        dados_json LONGTEXT NOT NULL,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 14. Recuperação de senha — tokens de redefinição (compatível com tabela legada PHP que usa created_at)
    await p.query(`
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id VARCHAR(64) PRIMARY KEY,
        user_id VARCHAR(64) NOT NULL,
        token_hash VARCHAR(64) NOT NULL,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_password_reset_token_hash (token_hash),
        INDEX idx_password_reset_user_id (user_id),
        UNIQUE KEY uq_token_hash (token_hash)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    // Migrações para tabela legada criada pelo PHP (id VARCHAR(36), user_id VARCHAR(255), created_at, TIMESTAMP, etc)
    try { await p.query(`ALTER TABLE password_reset_tokens ADD COLUMN criado_em DATETIME DEFAULT CURRENT_TIMESTAMP`); } catch (e) {}
    try { await p.query(`ALTER TABLE password_reset_tokens ADD COLUMN created_at DATETIME DEFAULT CURRENT_TIMESTAMP`); } catch (e) {}
    try { await p.query(`ALTER TABLE password_reset_tokens MODIFY COLUMN id VARCHAR(64)`); } catch (e) {}
    try { await p.query(`ALTER TABLE password_reset_tokens MODIFY COLUMN user_id VARCHAR(64)`); } catch (e) {}
    try { await p.query(`ALTER TABLE password_reset_tokens MODIFY COLUMN token_hash VARCHAR(64)`); } catch (e) {}
    try { await p.query(`ALTER TABLE password_reset_tokens ADD INDEX idx_password_reset_token_hash (token_hash)`); } catch (e) {}
    try { await p.query(`ALTER TABLE password_reset_tokens ADD INDEX idx_password_reset_user_id (user_id)`); } catch (e) {}
    // Backfill: se criado_em existe mas created_at é usado pelo PHP, sincroniza
    try { await p.query(`UPDATE password_reset_tokens SET criado_em = created_at WHERE criado_em IS NULL AND created_at IS NOT NULL`); } catch (e) {}
    try { await p.query(`UPDATE password_reset_tokens SET created_at = criado_em WHERE created_at IS NULL AND criado_em IS NOT NULL`); } catch (e) {}

    // 15. Isolamento por posse (IDOR mitigation) — adiciona criado_por onde falta
    for (const tbl of ['propostas','contratos','lancamentos','clientes','orcamentos_b2b','servicos']) {
      try { await p.query(`ALTER TABLE ${tbl} ADD COLUMN criado_por VARCHAR(64) NULL;`); } catch (e) {}
      try { await p.query(`ALTER TABLE ${tbl} ADD COLUMN tenant_id VARCHAR(64) NULL;`); } catch (e) {}
    }
    // Histórico já serve como audit log (propostas_historico)

    // 16. CRM — oportunidades e fornecedores (antes só em setup/migration_crm.php)
    await p.query(`
      CREATE TABLE IF NOT EXISTS oportunidades (
        id VARCHAR(32) NOT NULL PRIMARY KEY,
        cliente_id VARCHAR(32) NULL,
        nome VARCHAR(255) NOT NULL,
        valor_estimado DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        etapa VARCHAR(50) NOT NULL DEFAULT 'novo',
        previsao DATE NULL,
        responsavel VARCHAR(255),
        descricao TEXT,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    await p.query(`
      CREATE TABLE IF NOT EXISTS fornecedores (
        id VARCHAR(32) NOT NULL PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        contato VARCHAR(255),
        telefone VARCHAR(50),
        email VARCHAR(255),
        categoria VARCHAR(100),
        observacao TEXT,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 17. Logs e idempotência de Webhooks (Asaas e Assinafy)
    await p.query(`
      CREATE TABLE IF NOT EXISTS log_webhooks_asaas (
        id INT AUTO_INCREMENT PRIMARY KEY,
        event_key VARCHAR(191) UNIQUE,
        evento VARCHAR(100) NULL,
        payload LONGTEXT NULL,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await p.query(`ALTER TABLE log_webhooks_asaas ADD COLUMN event_key VARCHAR(191) NULL;`); } catch (e) {}
    try { await p.query(`CREATE UNIQUE INDEX uq_log_webhooks_asaas_event_key ON log_webhooks_asaas (event_key);`); } catch (e) {}

    await p.query(`
      CREATE TABLE IF NOT EXISTS log_webhooks_assinafy (
        id INT AUTO_INCREMENT PRIMARY KEY,
        event_key VARCHAR(191) UNIQUE,
        evento VARCHAR(100) NULL,
        payload LONGTEXT NULL,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await p.query(`ALTER TABLE log_webhooks_assinafy ADD COLUMN event_key VARCHAR(191) NULL;`); } catch (e) {}
    try { await p.query(`CREATE UNIQUE INDEX uq_log_webhooks_assinafy_event_key ON log_webhooks_assinafy (event_key);`); } catch (e) {}

    // 17. Cobrança via Mercado Pago (parcelas dos contratos viram lançamentos com cobrança no gateway)
    for (const col of [
      'contrato_id VARCHAR(64) NULL',
      'gateway VARCHAR(20) NULL',
      'forma_cobranca VARCHAR(20) NULL',
      'gateway_order_id VARCHAR(100) NULL',
      'gateway_payment_id VARCHAR(100) NULL',
      'gateway_url TEXT NULL',
      'gateway_codigo TEXT NULL',
      'gateway_status VARCHAR(40) NULL',
      'gateway_expira_em DATETIME NULL',
      'gateway_gerado_em DATETIME NULL',
      'gateway_tentativas INT DEFAULT 0',
      'gateway_erro TEXT NULL',
      'cobranca_enviada_em DATETIME NULL',
    ]) {
      try { await p.query(`ALTER TABLE lancamentos ADD COLUMN ${col};`); } catch (e) {}
    }
    try { await p.query(`CREATE INDEX idx_lancamentos_contrato_id ON lancamentos (contrato_id);`); } catch (e) {}
    try { await p.query(`CREATE INDEX idx_lancamentos_gateway_order ON lancamentos (gateway_order_id);`); } catch (e) {}
    await p.query(`
      CREATE TABLE IF NOT EXISTS log_webhooks_mercadopago (
        id INT AUTO_INCREMENT PRIMARY KEY,
        event_key VARCHAR(191) UNIQUE,
        evento VARCHAR(100) NULL,
        payload LONGTEXT NULL,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

  } catch (err: any) {
    console.error('Erro ao inicializar tabelas MySQL:', err.message);
  }
}

/** Helper de auditoria — registra acesso que muta dados */
export async function auditLog(userId: string, acao: string, tabela: string, registroId: string, ip?: string) {
  try {
    const p = getDbPool();
    const { mysqlSql, mysqlParams } = convertPgToMysql(
      'INSERT INTO propostas_historico (proposta_id, user_id, tipo, conteudo) VALUES ($1, $2, $3, $4)',
      [registroId, userId, acao, `${tabela}:${registroId} ip:${ip || ''}`]
    );
    await p.query(mysqlSql, mysqlParams);
  } catch {}
}

/** Verifica posse do registro — retorna true se pertence ao usuário ou usuário é admin */
export async function requireOwnership(table: string, id: string, user: { id: string; nivel: number }): Promise<boolean> {
  if (user.nivel === 1) return true;
  const row = await queryOne(`SELECT criado_por FROM ${table} WHERE id = $1 LIMIT 1`, [id]);
  if (!row) return false;
  // Se coluna não existe ou é null (dados legados), permite mas registra — migração pendente
  if (row.criado_por === null || row.criado_por === undefined) return true;
  return String(row.criado_por) === String(user.id);
}

let tablesInitialized = false;

function convertPgToMysql(sql: string, params: any[]): { mysqlSql: string; mysqlParams: any[] } {
  let mysqlSql = sql;
  let mysqlParams = [...params];

  mysqlSql = mysqlSql.replace(/\bFROM contas\b/gi, 'FROM contas_bancarias');
  mysqlSql = mysqlSql.replace(/\bJOIN contas\b/gi, 'JOIN contas_bancarias');
  mysqlSql = mysqlSql.replace(/\bINTO contas\b/gi, 'INTO contas_bancarias');
  mysqlSql = mysqlSql.replace(/\bUPDATE contas\b/gi, 'UPDATE contas_bancarias');
  mysqlSql = mysqlSql.replace(/\bDELETE FROM contas\b/gi, 'DELETE FROM contas_bancarias');

  mysqlSql = mysqlSql.replace(/\bFROM usuarios\b/gi, 'FROM users');
  mysqlSql = mysqlSql.replace(/\bJOIN usuarios\b/gi, 'JOIN users');
  mysqlSql = mysqlSql.replace(/\bINTO usuarios\b/gi, 'INTO users');
  mysqlSql = mysqlSql.replace(/\bUPDATE usuarios\b/gi, 'UPDATE users');
  mysqlSql = mysqlSql.replace(/\bDELETE FROM usuarios\b/gi, 'DELETE FROM users');

  mysqlSql = mysqlSql.replace(/\bILIKE\b/gi, 'LIKE');

  if (mysqlSql.includes('ON CONFLICT (nome) DO UPDATE SET cor = $3')) {
    mysqlSql = mysqlSql.replace('ON CONFLICT (nome) DO UPDATE SET cor = $3', 'ON DUPLICATE KEY UPDATE cor = VALUES(cor)');
  } else if (mysqlSql.includes('ON CONFLICT DO NOTHING') || mysqlSql.includes('ON CONFLICT (nome) DO NOTHING')) {
    mysqlSql = mysqlSql.replace(/ON CONFLICT.*DO NOTHING/gi, '');
    if (mysqlSql.trim().toUpperCase().startsWith('INSERT INTO')) {
      mysqlSql = mysqlSql.replace(/INSERT INTO/i, 'INSERT IGNORE INTO');
    }
  }

  if (mysqlSql.includes('ANY($1::text[])')) {
    mysqlSql = mysqlSql.replace('= ANY($1::text[])', 'IN (?)');
  }

  if (mysqlSql.includes("LIKE $1 || '%'")) {
    mysqlSql = mysqlSql.replace("LIKE $1 || '%'", 'LIKE ?');
    if (mysqlParams.length > 0 && typeof mysqlParams[0] === 'string' && !mysqlParams[0].endsWith('%')) {
      mysqlParams[0] = `${mysqlParams[0]}%`;
    }
  }

  // propostas_historico usa `created_at` (legado) — não converter para `criado_em`
  const hasPropostasHistorico = /\bpropostas_historico\b/i.test(mysqlSql);
  if (!hasPropostasHistorico) {
    mysqlSql = mysqlSql.replace(/\bcreated_at\b/gi, 'criado_em');
  } else {
    // para propostas_historico, normaliza ambos para created_at (tabela tem created_at, mas algumas queries usam criado_em)
    mysqlSql = mysqlSql.replace(/\bcriado_em\b/gi, 'created_at');
  }
  mysqlSql = mysqlSql.replace(/::text/gi, '');
  mysqlSql = mysqlSql.replace(/::numeric/gi, '');
  mysqlSql = mysqlSql.replace(/\$\d+/g, '?');

  return { mysqlSql, mysqlParams };
}

export async function query<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  if (!tablesInitialized) {
    tablesInitialized = true;
    await initTables();
  }

  try {
    const p = getDbPool();
    const { mysqlSql, mysqlParams } = convertPgToMysql(sql, params);
    const [rows] = await p.query(mysqlSql, mysqlParams);

    if (Array.isArray(rows)) {
      return rows as T[];
    }
    return [] as T[];
  } catch (err: any) {
    if (!err.message?.includes('Duplicate column name')) {
      console.error('MySQL Query Error:', err.message, 'SQL:', sql);
    }
    throw err;
  }
}

// Consulta sem a preparação de tabelas (initTables roda ~100 comandos na primeira chamada).
// Para webhooks: o remetente desiste se a resposta passar de ~10s, e as tabelas já existem.
export async function queryDireto<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const [rows] = await getDbPool().query(sql, params);
  return Array.isArray(rows) ? (rows as T[]) : ([] as T[]);
}

export async function queryOne<T = any>(sql: string, params: any[] = []): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}
