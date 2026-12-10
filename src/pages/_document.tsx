import Document, { Html, Head, Main, NextScript } from 'next/document';

export default class MyDocument extends Document {
  render() {
    // A proposta pública carrega as próprias fontes; as do ERP (Hanken, JetBrains, Outfit e
    // Material Symbols com display=block) só atrasavam a abertura no celular.
    const fontesErp = this.props.__NEXT_DATA__.page !== '/p/[slug]';
    return (
      <Html lang="pt-BR">
        <Head>
          <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
          <link rel="shortcut icon" href="/favicon.ico" />
          <link rel="apple-touch-icon" href="/favicon.svg" />
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          {fontesErp && (
            <>
              <link
                href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;1,400&family=JetBrains+Mono:wght@400;500;600;700&family=Outfit:wght@400;500;600;700&display=swap"
                rel="stylesheet"
              />
              <link
                href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0,0&display=block"
                rel="stylesheet"
              />
            </>
          )}
        </Head>
        <body className="bg-[#f9fafb] text-[#111827] font-sans antialiased">
          <Main />
          <NextScript />
        </body>
      </Html>
    );
  }
}
