// Monta os 4 documentos avulsos (Encaminhamento, Atestado, Declaração, Receituário) com o mesmo visual,
// textos e posições do SGO_RA, e tranca o PDF contra edição
// (padrão do PDF, revisão 4, AES-128; senha de edição sorteada na hora e descartada).
// Tudo acontece dentro do aparelho: nenhum dado sai daqui.
// © 2026 Marcia Sales. Todos os direitos reservados.
(function () {
  const { PDFDocument, StandardFonts, rgb, PDFNumber, PDFString, PDFHexString, PDFDict, PDFArray, PDFRawStream } = PDFLib;
  const W = 595.28, H = 841.89, preto = rgb(0, 0, 0);
  const X = W * 0.10, LARG = W * 0.80, TAM = 12, ENTRE = 18;

  // ---------- texto ----------
  function limpar(font, t) {
    let s = '';
    for (const ch of String(t || '').replace(/\r/g, '').replace(/\t/g, ' ')) {
      if (ch === '\n') { s += ch; continue; }
      try { font.widthOfTextAtSize(ch, TAM); s += ch; } catch { s += '?'; }
    }
    return s;
  }
  // quebra em linhas; "fim" marca a última linha do parágrafo (essa não é justificada)
  function quebrar(texto, font, tam, larg) {
    const linhas = [];
    for (const par of texto.split('\n')) {
      if (!par.trim()) { linhas.push({ t: '', fim: true }); continue; }
      let atual = '';
      for (const palavra of par.trim().split(/ +/)) {
        const teste = atual ? atual + ' ' + palavra : palavra;
        if (font.widthOfTextAtSize(teste, tam) <= larg) { atual = teste; continue; }
        if (atual) linhas.push({ t: atual, fim: false });
        let p = palavra; // palavra maior que a linha: corta
        while (font.widthOfTextAtSize(p, tam) > larg) {
          let n = p.length; while (n > 1 && font.widthOfTextAtSize(p.slice(0, n), tam) > larg) n--;
          linhas.push({ t: p.slice(0, n), fim: false }); p = p.slice(n);
        }
        atual = p;
      }
      linhas.push({ t: atual, fim: true });
    }
    return linhas;
  }

  const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  const extenso = (iso) => { if (!iso) return ''; const [a, m, d] = iso.split('-').map(Number); return `${String(d).padStart(2, '0')} de ${MESES[m - 1]} de ${a}`; };
  const br = (iso) => { if (!iso) return ''; const [a, m, d] = iso.split('-'); return `${d}/${m}/${a}`; };

  // cada documento: fundo, se o rodapé já vem na imagem, onde o texto começa e o que vai escrito
  const MODELOS = {
    encaminhamento: { fundo: 'fundo_encaminhamento.png', rodapeNaImagem: false, titulo: 'Encaminhamento' },
    atestado:       { fundo: 'fundo_atestado.png',       rodapeNaImagem: true,  titulo: 'Atestado fisioterapêutico' },
    declaracao:     { fundo: 'fundo_declaracao.png',     rodapeNaImagem: true,  titulo: 'Declaração de comparecimento' },
    receituario:    { fundo: 'fundo_receituario.png',    rodapeNaImagem: false, titulo: 'Receituário' },
  };

  async function montar(tipo, d, assinaturaPng) {
    const M = MODELOS[tipo];
    const pdf = await PDFDocument.create();
    pdf.setTitle(M.titulo + (d.nome ? ' — ' + d.nome : ''));
    pdf.setAuthor('RA Fisioterapia e Osteopatia Ltda.');
    pdf.setLanguage('pt-BR');
    const times = await pdf.embedFont(StandardFonts.TimesRoman);
    const timesB = await pdf.embedFont(StandardFonts.TimesRomanBold);
    const fundo = await pdf.embedPng(await (await fetch(M.fundo)).arrayBuffer());
    const assin = await pdf.embedPng(assinaturaPng);
    const LIMITE = M.rodapeNaImagem ? 780 : 770;   // nada passa do rodapé

    // tudo o que é desenhado no PDF também é anotado, para a prévia na tela (o iPhone não encolhe PDF)
    const fontes = new Map([[times, 'normal'], [timesB, 'bold']]);
    const imagens = new Map([[fundo, M.fundo], [assin, URL.createObjectURL(new Blob([assinaturaPng], { type: 'image/png' }))]]);
    const paginas = [], folhas = [];
    let pg, y;
    const novaPagina = (topo) => {
      pg = pdf.addPage([W, H]);
      const ops = []; paginas.push(ops); folhas.push(pg);
      for (const m of ['drawImage', 'drawText', 'drawRectangle', 'drawLine']) {
        const original = pg[m].bind(pg);
        pg[m] = (a, b) => { ops.push([m, a, b]); return original(a, b); };
      }
      pg.drawImage(fundo, { x: 0, y: 0, width: W, height: H });
      if (!M.rodapeNaImagem) {
        pg.drawRectangle({ x: 0, y: 0, width: W, height: H - 785, color: rgb(0xcc / 255, 0xdf / 255, 0xdb / 255) });
        const rod = (t, yy) => pg.drawText(t, { x: (W - times.widthOfTextAtSize(t, 10)) / 2, y: H - yy, size: 10, font: times, color: preto });
        rod('RA FISIOTERAPIA E OSTEOPATIA LTDA — CNPJ 50.473.333/0001-06', 798);
        rod('Rua Visconde de Pirajá, 82 – sala 803 – Ipanema – Rio de Janeiro/RJ – CEP: 22410-000', 812);
      }
      y = topo;
    };
    const escrever = (t, x, base, f = times, tam = TAM) => pg.drawText(t, { x, y: H - base, size: tam, font: f, color: preto });
    const centro = (t, base, f = times, tam = TAM) => escrever(t, (W - f.widthOfTextAtSize(t, tam)) / 2, base, f, tam);
    let virarPagina = () => novaPagina(175);
    let limite = LIMITE;
    const garantir = (altura) => { if (y + altura > limite) virarPagina(); };
    // texto justificado, como no SGO_RA (a última linha de cada parágrafo fica à esquerda)
    const corpo = (texto) => {
      for (const l of quebrar(limpar(times, texto), times, TAM, LARG)) {
        garantir(ENTRE);
        const palavras = l.t.split(' ');
        if (l.t && !l.fim && palavras.length > 1) {
          const ocupado = palavras.reduce((s, p) => s + times.widthOfTextAtSize(p, TAM), 0);
          const vao = (LARG - ocupado) / (palavras.length - 1);
          let x = X; for (const p of palavras) { escrever(p, x, y + 12); x += times.widthOfTextAtSize(p, TAM) + vao; }
        } else if (l.t) escrever(l.t, X, y + 12);
        y += ENTRE;
      }
    };
    const aL = 112.5, aA = aL * 146 / 340;
    const assinatura = (espaco = 33) => {
      garantir(espaco + 18 + aA + 44);   // data e assinatura sempre juntas
      y += espaco;
      centro(limpar(times, 'Rio de Janeiro, ' + extenso(d.dataDoc)), y + 12); y += 18;
      pg.drawImage(assin, { x: (W - aL) / 2, y: H - (y + aA), width: aL, height: aA }); y += aA;
      centro('Dra. Raquel Abrantes Quintella', y + 12, timesB); y += 14;
      centro('Fisioterapeuta e Osteopata', y + 12); y += 14;
      centro('Crefito 2: 57198-F', y + 12);
    };

    if (tipo === 'encaminhamento') {
      novaPagina(267.7);
      const campo = (rot, val, x, base) => { escrever(rot, x, base, timesB); escrever(limpar(times, val), x + timesB.widthOfTextAtSize(rot + ' ', TAM), base); };
      campo('Nome:', d.nome, 41, 206);
      campo('Sexo:', d.sexo, 396.5, 206);
      campo('Nascimento:', d.nascimento, 41, 232);
      campo('CPF:', d.cpf, 189.3, 232);
      for (const [titulo, texto] of [['EVOLUÇÃO', d.evolucao], ['ENCAMINHAMENTO', d.encaminhamento]]) {
        garantir(19.5 + 12 + 12 + ENTRE);          // título nunca fica sozinho
        y += 19.5; centro(titulo, y + 10, timesB); y += 12 + 12;
        corpo(texto);
      }
    } else if (tipo === 'atestado' || tipo === 'declaracao') {
      const texto = tipo === 'atestado'
        ? `Atesto para os devidos fins, que ${d.nome || ''}, portador(a) do RG nº ${d.rg || ''} e CPF nº ${d.cpf || ''}, esteve sob os meus cuidados no dia ${d.data ? br(d.data) : '____/____/________'}, e necessita de ${d.dias ? String(d.dias).padStart(2, '0') : '__'} dia(s) de afastamento de suas atividades laborais e/ou escolares.`
        : `Declaro para os devidos fins, que ${d.nome || ''}, portador(a) do RG nº ${d.rg || ''} e CPF nº ${d.cpf || ''}, compareceu ao meu consultório no dia ${d.data ? br(d.data) : '____/____/________'}, no intervalo de horário de ${d.horaIni || '__:__'}h às ${d.horaFim || '__:__'}h, para fins de tratamento de fisioterapia e osteopatia.`;
      novaPagina(204.6);
      // título sublinhado (18,7 px = 14 pt), como no SGO_RA
      const tam = 14, larg = timesB.widthOfTextAtSize(M.titulo, tam), xt = (W - larg) / 2;
      y += 19.5; escrever(M.titulo, xt, y + 12, timesB, tam);
      pg.drawLine({ start: { x: xt, y: H - (y + 14) }, end: { x: xt + larg, y: H - (y + 14) }, thickness: 0.8, color: preto });
      y += 14 + 30;
      corpo(texto);
    } else if (tipo === 'receituario') {
      novaPagina(139);
      corpo(d.texto);
    }
    assinatura();

    // ---------- páginas de fotos (só no encaminhamento e só se houver fotos) ----------
    const secoes = tipo === 'encaminhamento'
      ? [['REGISTRO INICIAL', d.fotos && d.fotos.antes], ['REGISTRO ATUAL', d.fotos && d.fotos.depois]].filter(([, s]) => s && s.fotos && s.fotos.length)
      : [];
    if (secoes.length) {
      // FOLHAS DE FOTOS (refeito em 23/12 pelo esboço da Marcia): até 4 quadros IGUAIS por folha (2 em cima, 2 embaixo);
      // a foto PREENCHE o quadro (as sobras são aparadas pelo centro, sem faixa cinza e sem moldura); 1 foto na linha =
      // centralizada, do mesmo tamanho; 3 = duas lado a lado e a terceira centralizada embaixo. As partes seguem uma
      // depois da outra (2 do inicial + 2 do atual cabem numa folha só). Data e assinatura sempre junto com as últimas fotos.
      // 29/12 (Marcia): o documento todo sobe uma linha e meia (PRONTUÁRIO, Nome, títulos, fotos); sobra espaço embaixo
      const SOBE = 1.5 * ENTRE, TOPO_ANTES = 194, Y_NOME = 184 - SOBE, TOPO = TOPO_ANTES - SOBE, GAP = 14, DATA = 16, LCOL = (LARG - GAP) / 2;
      limite = LIMITE - 4;
      const T_TIT = 4 + 22, T_DEPOIS = 4;                 // espaço do título da parte e depois do comentário
      const ASSIN = 30 + 18 + aA + 44 + 6;                // data, assinatura, nome, profissão, Crefito
      const temData = (r) => r.some((f) => f.data);
      const linhasCom = (s) => quebrar(limpar(times, s.comentario || ''), times, TAM, LARG).filter((l) => l.t).length;
      // linhas de fotos (2 por linha), na ordem
      const linhas = [];
      secoes.forEach(([titulo, s]) => {
        for (let i = 0; i < s.fotos.length; i += 2) linhas.push({ titulo, s, primeira: i === 0, inicioFolha: false, fotos: s.fotos.slice(i, i + 2) });
      });
      // distribui as linhas nas folhas com quadros de altura h (no máximo 2 linhas por folha)
      const distribuir = (h, topo = TOPO) => {
        const folhasF = []; let atual = null, yy = 0;
        const alturaLinha = (ln, comTitulo) => (comTitulo ? T_TIT + linhasCom(ln.s) * ENTRE * (ln.primeira ? 1 : 0) + T_DEPOIS : 0) + h + (temData(ln.fotos) ? DATA : 0) + GAP;
        for (const ln of linhas) {
          const novaParte = !atual || atual.linhas.length === 0 || atual.linhas[atual.linhas.length - 1].s !== ln.s;
          const precisa = alturaLinha(ln, novaParte);
          if (!atual || atual.linhas.length === 2 || yy + precisa > limite) {
            atual = { linhas: [] }; folhasF.push(atual); yy = topo;
            yy += alturaLinha(ln, true);
          } else yy += precisa;
          atual.linhas.push(ln); atual.fim = yy;
        }
        // a assinatura vai na última folha: se não couber, a última linha de fotos desce com ela (nunca sozinha)
        const ult = folhasF[folhasF.length - 1];
        if (ult.fim - GAP + ASSIN > limite && ult.linhas.length > 1) folhasF.push({ linhas: [ult.linhas.pop()] });
        else if (ult.fim - GAP + ASSIN > limite) return null;
        return folhasF;
      };
      // tamanho padrão do quadro (como no esboço); só encolhe um pouco se isso evitar uma folha a mais
      // (o tamanho é escolhido com o topo de antes: as fotos não mudam de tamanho por o documento ter subido)
      let H_QUADRO = 150, folhasFotos = distribuir(150, TOPO_ANTES);
      for (let h = 145; h >= 115; h -= 5) {
        const tentativa = distribuir(h, TOPO_ANTES);
        if (tentativa && (!folhasFotos || tentativa.length < folhasFotos.length)) { folhasFotos = tentativa; H_QUADRO = h; }
      }
      if (!folhasFotos) { H_QUADRO = 115; folhasFotos = distribuir(115, TOPO_ANTES) || [{ linhas }]; }
      // com esse tamanho, distribui de novo com o documento mais acima (o espaço ganho fica embaixo, para texto)
      folhasFotos = distribuir(H_QUADRO) || folhasFotos;
      // apara cada foto no formato do quadro (corte pelo centro), no próprio aparelho
      const MOL = 3;                                       // moldura fina: margem branca + contorno (pedido da Marcia)
      const razao = (LCOL - 2 * MOL) / (H_QUADRO - 2 * MOL);
      const recortar = async (bytes) => {
        const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
        let sw = bmp.width, sh = bmp.height;
        if (sw / sh > razao) sw = sh * razao; else sh = sw / razao;
        const larg = Math.min(1200, Math.round(sw)), alt = Math.round(larg / razao);
        const cv = document.createElement('canvas'); cv.width = larg; cv.height = alt;
        cv.getContext('2d').drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, larg, alt);
        if (bmp.close) bmp.close();
        const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.9));
        return new Uint8Array(await blob.arrayBuffer());
      };
      for (const [, s] of secoes) for (const f of s.fotos) {
        const b = await recortar(f.bytes);
        f.img = await pdf.embedJpg(b);
        imagens.set(f.img, URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })));
      }
      const nomePaciente = () => {
        // o título PRONTUÁRIO vem desenhado no fundo: nas folhas de fotos ele é coberto com a cor do fundo e escrito mais acima
        const sx = W / 1241, sy = H / 1754;
        pg.drawRectangle({ x: 503 * sx, y: H - 334 * sy, width: 194 * sx, height: 36 * sy, color: rgb(205 / 255, 223 / 255, 219 / 255) });
        const tt = 'PRONTUÁRIO', tamT = 12 * (168 * sx) / timesB.widthOfTextAtSize(tt, 12);
        escrever(tt, 599 * sx - timesB.widthOfTextAtSize(tt, tamT) / 2, 326.5 * sy - SOBE, timesB, tamT);
        escrever('Nome:', 41, Y_NOME, timesB);
        escrever(limpar(times, d.nome), 41 + timesB.widthOfTextAtSize('Nome: ', TAM), Y_NOME);
      };
      virarPagina = () => { novaPagina(TOPO); nomePaciente(); };
      for (const folha of folhasFotos) {
        virarPagina();
        let parte = null;
        for (const ln of folha.linhas) {
          if (ln.s !== parte) {
            parte = ln.s;
            y += 4; centro(ln.primeira ? ln.titulo : ln.titulo + ' (continuação)', y + 10, timesB); y += 22;
            if (ln.primeira && ln.s.comentario) corpo(ln.s.comentario);
            y += T_DEPOIS;
          }
          ln.fotos.forEach((f, j) => {
            const cx = ln.fotos.length === 1 ? W / 2 : X + j * (LCOL + GAP) + LCOL / 2;
            pg.drawRectangle({ x: cx - LCOL / 2, y: H - (y + H_QUADRO), width: LCOL, height: H_QUADRO, color: rgb(1, 1, 1), borderColor: rgb(0.62, 0.70, 0.68), borderWidth: 0.6 });
            pg.drawImage(f.img, { x: cx - LCOL / 2 + MOL, y: H - (y + H_QUADRO) + MOL, width: LCOL - 2 * MOL, height: H_QUADRO - 2 * MOL });
            if (f.data) { const t = limpar(times, f.data); escrever(t, cx - times.widthOfTextAtSize(t, 10) / 2, y + H_QUADRO + 12, times, 10); }
          });
          y += H_QUADRO + (temData(ln.fotos) ? DATA : 0) + GAP;
        }
      }
      y -= GAP;
      // data e assinatura: sempre UMA LINHA E MEIA depois da última linha de fotos, em qualquer folha (pedido da Marcia, 28/12); o tamanho das fotos não muda
      assinatura(1.5 * ENTRE);   // uma linha e meia (cabe na folga já reservada em ASSIN: o tamanho das fotos não muda)
      // numeração: "Página N de M", em todas as folhas
      const total = folhas.length;
      folhas.forEach((folha, i) => {
        const t = `Página ${i + 1} de ${total}`;
        folha.drawText(t, { x: X + LARG - times.widthOfTextAtSize(t, 9), y: H - 781, size: 9, font: times, color: preto });
      });
    }
    ultimaPrevia = { paginas, fontes, imagens };
    return pdf.save({ useObjectStreams: false });
  }

  // ---------- prévia: cada folha vira uma imagem do tamanho da tela ----------
  let ultimaPrevia = null;
  const carregar = (src) => new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = src; });
  async function previa(larguraCss) {
    if (!ultimaPrevia) return [];
    const { paginas, fontes, imagens } = ultimaPrevia;
    const cache = new Map();
    for (const [img, src] of imagens) cache.set(img, await carregar(src));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    // o iPhone não desenha imagens com mais de ~16 milhões de pontos: no zoom alto, usa menos pontos
    const esc = Math.min((larguraCss / W) * dpr, Math.sqrt(12e6 / (W * H)));
    const cor = (c) => c ? `rgb(${Math.round(c.red * 255)},${Math.round(c.green * 255)},${Math.round(c.blue * 255)})` : '#000';
    return paginas.map((ops) => {
      const cv = document.createElement('canvas');
      cv.width = Math.round(W * esc); cv.height = Math.round(H * esc);
      cv.style.width = larguraCss + 'px'; cv.style.height = Math.round(larguraCss * H / W) + 'px';
      const c = cv.getContext('2d');
      c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
      c.scale(esc, esc);
      for (const [m, a, b] of ops) {
        if (m === 'drawImage') c.drawImage(cache.get(a), b.x, H - b.y - b.height, b.width, b.height);
        else if (m === 'drawRectangle') { c.fillStyle = cor(a.color); c.fillRect(a.x, H - a.y - a.height, a.width, a.height); if (a.borderWidth) { c.strokeStyle = cor(a.borderColor); c.lineWidth = a.borderWidth; c.strokeRect(a.x, H - a.y - a.height, a.width, a.height); } }
        else if (m === 'drawLine') { c.strokeStyle = cor(a.color); c.lineWidth = a.thickness || 1; c.beginPath(); c.moveTo(a.start.x, H - a.start.y); c.lineTo(a.end.x, H - a.end.y); c.stroke(); }
        else if (m === 'drawText') { c.fillStyle = cor(b.color); c.font = `${fontes.get(b.font) === 'bold' ? 'bold ' : ''}${b.size}px "Times New Roman", Times, serif`; c.fillText(a, b.x, H - b.y); }
      }
      return cv;
    });
  }
  window.previaDocumento = previa;
  // para os testes: quantas imagens (fundo, fotos, assinatura) cada folha tem
  // (para os testes) altura e largura de cada foto e quantos retângulos há em cada folha (sem moldura = só o rodapé)
  window.medidasFotos = () => (ultimaPrevia ? ultimaPrevia.paginas.map((ops) => ops.filter((o) => o[0] === 'drawImage').slice(1).map((o) => [Math.round(o[2].width), Math.round(o[2].height)])) : []);
  window.retangulosPorFolha = () => (ultimaPrevia ? ultimaPrevia.paginas.map((ops) => ops.filter((o) => o[0] === 'drawRectangle').length) : []);
  window.imagensPorFolha = () => (ultimaPrevia ? ultimaPrevia.paginas.map((ops) => ops.filter((o) => o[0] === 'drawImage').length) : []);
  window.limparPreviaDocumento = () => {
    if (ultimaPrevia) for (const src of ultimaPrevia.imagens.values()) if (src.startsWith('blob:')) URL.revokeObjectURL(src);
    ultimaPrevia = null;
  };

  // ---------- proteção ----------
  const PAD = new Uint8Array([0x28,0xBF,0x4E,0x5E,0x4E,0x75,0x8A,0x41,0x64,0x00,0x4E,0x56,0xFF,0xFA,0x01,0x08,0x2E,0x2E,0x00,0xB6,0xD0,0x68,0x3E,0x80,0x2F,0x0C,0xA9,0xFE,0x64,0x53,0x69,0x7A]);
  const juntar = (...partes) => { const n = partes.reduce((s, p) => s + p.length, 0); const o = new Uint8Array(n); let i = 0; for (const p of partes) { o.set(p, i); i += p.length; } return o; };
  function md5(bytes) {
    const K = new Uint32Array(64), S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
    const len = bytes.length, total = (((len + 8) >>> 6) + 1) * 64, m = new Uint8Array(total);
    m.set(bytes); m[len] = 0x80;
    const bits = len * 8; for (let i = 0; i < 8; i++) m[total - 8 + i] = Math.floor(bits / Math.pow(2, 8 * i)) & 255;
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const Mw = new Uint32Array(16);
    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) Mw[i] = m[off + i * 4] | (m[off + i * 4 + 1] << 8) | (m[off + i * 4 + 2] << 16) | (m[off + i * 4 + 3] << 24);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        F = (F + A + K[i] + Mw[g]) >>> 0; A = D; D = C; C = B;
        B = (B + ((F << S[i]) | (F >>> (32 - S[i])))) >>> 0;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    const o = new Uint8Array(16);
    [a0, b0, c0, d0].forEach((v, i) => { for (let j = 0; j < 4; j++) o[i * 4 + j] = (v >>> (8 * j)) & 255; });
    return o;
  }
  function rc4(key, data) {
    const S = new Uint8Array(256); for (let i = 0; i < 256; i++) S[i] = i;
    let j = 0; for (let i = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t; }
    const o = new Uint8Array(data.length); let i = 0; j = 0;
    for (let k = 0; k < data.length; k++) { i = (i + 1) & 255; j = (j + S[i]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t; o[k] = data[k] ^ S[(S[i] + S[j]) & 255]; }
    return o;
  }
  const xorK = (k, n) => k.map((b) => b ^ n);
  // imprimir (4), preencher (256), acessibilidade (512), impressão boa (2048); sem alterar, copiar, comentar, montar
  const PERM = (0xFFFFF000 | 0xC0 | 4 | 256 | 512 | 2048) | 0;
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

  async function proteger(bytes) {
    const senha = crypto.getRandomValues(new Uint8Array(32)); // senha de edição sorteada e descartada
    const id = crypto.getRandomValues(new Uint8Array(16));
    let h = md5(senha); for (let i = 0; i < 50; i++) h = md5(h);
    const kO = h.slice(0, 16);
    let O = rc4(kO, PAD); for (let i = 1; i <= 19; i++) O = rc4(xorK(kO, i), O);
    const p = new Uint8Array(4); new DataView(p.buffer).setInt32(0, PERM, true);
    let k = md5(juntar(PAD, O, p, id)); for (let i = 0; i < 50; i++) k = md5(k.slice(0, 16));
    const KEY = k.slice(0, 16);
    let U = rc4(KEY, md5(juntar(PAD, id))); for (let i = 1; i <= 19; i++) U = rc4(xorK(KEY, i), U);
    U = juntar(U, crypto.getRandomValues(new Uint8Array(16)));

    const cifrar = async (num, gen, dados) => {
      const ck = md5(juntar(KEY, new Uint8Array([num & 255, (num >> 8) & 255, (num >> 16) & 255, gen & 255, (gen >> 8) & 255]), new TextEncoder().encode('sAlT')));
      const iv = crypto.getRandomValues(new Uint8Array(16));
      const chave = await crypto.subtle.importKey('raw', ck, 'AES-CBC', false, ['encrypt']);
      return juntar(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, chave, dados)));
    };
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    const ctx = pdf.context;
    const cifrarValor = async (v, num, gen) => {
      if (v instanceof PDFString || v instanceof PDFHexString) return PDFHexString.of(hex(await cifrar(num, gen, v.asBytes())));
      if (v instanceof PDFDict) { for (const [kk, vv] of v.entries()) v.set(kk, await cifrarValor(vv, num, gen)); return v; }
      if (v instanceof PDFArray) { for (let i = 0; i < v.size(); i++) v.set(i, await cifrarValor(v.get(i), num, gen)); return v; }
      return v;
    };
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      const num = ref.objectNumber, gen = ref.generationNumber;
      if (obj instanceof PDFRawStream) {
        await cifrarValor(obj.dict, num, gen);
        ctx.assign(ref, PDFRawStream.of(obj.dict, await cifrar(num, gen, obj.contents)));
      } else await cifrarValor(obj, num, gen);
    }
    const cf = ctx.obj({ StdCF: ctx.obj({ CFM: 'AESV2', AuthEvent: 'DocOpen', Length: 16 }) });
    const enc = ctx.obj({ Filter: 'Standard', V: 4, R: 4, Length: 128, CF: cf, StmF: 'StdCF', StrF: 'StdCF',
      O: PDFHexString.of(hex(O)), U: PDFHexString.of(hex(U)), P: PDFNumber.of(PERM) });
    ctx.trailerInfo.Encrypt = ctx.register(enc);
    ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(hex(id)), PDFHexString.of(hex(id))]);
    return pdf.save({ useObjectStreams: false, updateFieldAppearances: false });
  }

  window.gerarDocumentoPDF = async (tipo, dados, assinaturaPng) => proteger(await montar(tipo, dados, assinaturaPng));
  window.MODELOS_DOCUMENTOS = MODELOS;
})();
