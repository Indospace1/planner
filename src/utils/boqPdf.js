// Bill of quantities PDF for the fulfillment dialog, laid out like the triconville.com shared order page:
// logo header, project info, then one table per space (the "By space" view) and the grand total.
// jsPDF is loaded only when a PDF is made, so it stays out of the main bundle.
import { formatCurrency } from '../services/authService'
import { getSwatchDisplay } from './materialUtils'

const BRAND = [145, 88, 68]     // #915844
const INK = [13, 13, 13]
const TEXT = [17, 24, 39]
const MUTED = [107, 114, 128]
const LINE = [229, 231, 235]
const SOFT = [243, 244, 246]

const PAGE_W = 210
const PAGE_H = 297
const M = 14                     // side margin
const BOTTOM = PAGE_H - 16       // last y for content; the footer sits below
const COL = {
  product: M,
  material: M + 60,
  price: M + 140,                // right edge
  qty: M + 152,                  // centre
  subtotal: PAGE_W - M,          // right edge
}
const IMG = 11
const MAT_W = 62
const NAME_W = 46

// The standard PDF fonts only cover Latin-1; swap the few characters we use that fall outside it.
const clean = (v) => String(v ?? '')
  .replace(/[‘’]/g, "'")
  .replace(/[“”]/g, '"')
  .replace(/[–—]/g, '-')
  .replace(/›/g, '»')
  .replace(/…/g, '...')
  .replace(/[^\x00-\xFF]/g, '')

const toRgb = (() => {
  let ctx
  return (color) => {
    ctx ??= document.createElement('canvas').getContext('2d')
    ctx.fillStyle = '#cbd5e1'
    ctx.fillStyle = color || '#cbd5e1'
    const v = ctx.fillStyle
    if (v.startsWith('#')) return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16))
    const m = v.match(/\d+(\.\d+)?/g)
    return m ? m.slice(0, 3).map(Number) : [203, 213, 225]
  }
})()

// Loads an image (any format the browser reads) as a square JPEG data URL on white, or null.
async function loadImage(url, px = 160) {
  if (!url) return null
  try {
    const res = await fetch(url, { mode: 'cors', signal: AbortSignal.timeout(10000) })
    if (!res.ok) return null
    const bmp = await createImageBitmap(await res.blob())
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = px
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, px, px)
    const s = Math.min(px / bmp.width, px / bmp.height)
    const w = bmp.width * s
    const h = bmp.height * s
    ctx.drawImage(bmp, (px - w) / 2, (px - h) / 2, w, h)
    return canvas.toDataURL('image/jpeg', 0.85)
  } catch {
    return null
  }
}

// The logo is an SVG; jsPDF needs a bitmap, so draw it on a canvas first.
async function loadLogo() {
  try {
    const svg = await (await fetch('/triconville-logo.svg')).text()
    const img = new Image()
    img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = Math.round(960 * (img.naturalHeight / img.naturalWidth))
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    URL.revokeObjectURL(img.src)
    return { data: canvas.toDataURL('image/png'), ratio: canvas.height / canvas.width }
  } catch {
    return null
  }
}

// One line per chosen finish: code, name and swatch (image or colour).
function materialsOf(row) {
  const sw = row.swatches && typeof row.swatches === 'object' ? row.swatches : null
  const list = sw
    ? Object.entries(sw)
      .filter(([k, v]) => k !== 'optionHide' && v && typeof v === 'object')
      .map(([, v]) => {
        const d = getSwatchDisplay(v)
        return { code: v.code || '', name: v.name || '', imageUrl: d.imageUrl, color: d.color }
      })
    : []
  if (list.length) return list
  return [{ code: '', name: row.finishLabel || row.color || '', imageUrl: row.swatchImage, color: row.color }]
}

const formatDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

const safeName = (s) => clean(s).replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-').slice(0, 80) || 'project'

// The client BOQ swaps every price for the client price (public_archi). Rows without one get no price
// ("On request") and stay out of the totals, so a client never sees a total built on a wrong price.
function withClientPrices(groups) {
  let totalValue = 0
  let missing = 0
  const priced = groups.map((g) => {
    let subtotal = 0
    const items = g.items.map((row) => {
      const price = row.publicUnitPrice
      if (price == null) {
        missing += 1
        return { ...row, unitPrice: null, subtotal: null }
      }
      const sub = price * row.totalQuantity
      subtotal += sub
      return { ...row, unitPrice: price, subtotal: sub }
    })
    totalValue += subtotal
    return { ...g, items, subtotal: items.some((r) => r.subtotal != null) ? subtotal : null }
  })
  const anyPrice = priced.some((g) => g.subtotal != null)
  return { groups: priced, totalValue: anyPrice ? totalValue : null, missing }
}

/**
 * Builds the BOQ PDF. Returns the jsPDF document; call .save(name) or .output('blob') on it.
 * project: { id, name, client, location }; user: { fullname, name, company, email }
 * fulfillment: computeProjectFulfillment() result; currency: user.currency
 * audience: 'user' (designer/architect price) or 'client' (public_archi price)
 */
export async function buildBoqPdf({ project, user, fulfillment, currency, audience = 'user' }) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const money = (v) => (v == null ? 'On request' : clean(formatCurrency(v, currency)))
  const forClient = audience === 'client'
  const withItems = (fulfillment.spaceGroups || []).filter((g) => g.items.length > 0)
  const client = forClient ? withClientPrices(withItems) : null
  const groups = client ? client.groups : withItems
  const totalValue = client ? client.totalValue : fulfillment.totalValue
  const priceLabel = forClient ? 'Client price' : 'Designer price, excl. VAT'

  // Fetch every product image and swatch image once, in parallel.
  const urls = new Set()
  for (const g of groups) {
    for (const row of g.items) {
      if (row.featuredImage) urls.add(row.featuredImage)
      for (const m of materialsOf(row)) if (m.imageUrl) urls.add(m.imageUrl)
    }
  }
  const [logo, ...loaded] = await Promise.all([
    loadLogo(),
    ...[...urls].map(async (u) => [u, await loadImage(u, u.includes('/swatch_option/') ? 64 : 160)]),
  ])
  const images = new Map(loaded)

  const font = (size, style = 'normal', color = TEXT) => {
    doc.setFont('helvetica', style)
    doc.setFontSize(size)
    doc.setTextColor(...color)
  }
  const rule = (y, color = LINE, width = 0.2, x1 = M, x2 = PAGE_W - M) => {
    doc.setDrawColor(...color)
    doc.setLineWidth(width)
    doc.line(x1, y, x2, y)
  }
  const label = (text, x, y, align = 'left') => {
    font(6.5, 'normal', MUTED)
    // jsPDF adds letter spacing after the last letter too, so shift right-aligned labels back by it.
    const t = clean(text).toUpperCase()
    const cs = 0.15
    const shift = align === 'right' ? cs * t.length : align === 'center' ? (cs * t.length) / 2 : 0
    doc.text(t, x - shift, y, { align, charSpace: cs })
  }

  // ── Header ──
  let y = 16
  if (logo) {
    const h = 6.5
    doc.addImage(logo.data, 'PNG', M, y - 1, h / logo.ratio, h)
  } else {
    font(18, 'bold', BRAND)
    doc.text('Triconville', M, y + 4.5)
  }
  const from = [user?.fullname || user?.name, user?.company, user?.email, 'triconville.com'].filter(Boolean)
  from.forEach((line, i) => {
    font(i === 0 ? 8 : 7, i === 0 ? 'bold' : 'normal', i === 0 ? TEXT : MUTED)
    doc.text(clean(line), PAGE_W - M, y + 1 + i * 3.6, { align: 'right' })
  })
  y = Math.max(y + 9, y + 1 + from.length * 3.6) + 2
  rule(y, INK, 0.45)

  y += 8
  font(7.5, 'bold', BRAND)
  doc.text('BILL OF QUANTITIES', M, y, { charSpace: 0.3 })
  y += 7
  font(18, 'normal', INK)
  doc.text(doc.splitTextToSize(clean(project.name), PAGE_W - 2 * M)[0], M, y)

  // Info row
  y += 9
  const info = [
    ['Company', user?.company || '-'],
    ['Prepared by', user?.fullname || user?.name || '-'],
    ['Client', project.client || '-'],
    ['Date', formatDate(new Date())],
  ]
  const infoW = (PAGE_W - 2 * M) / info.length
  info.forEach(([k, v], i) => {
    label(k, M + i * infoW, y)
    font(8, 'bold', TEXT)
    doc.text(doc.splitTextToSize(clean(v), infoW - 4)[0], M + i * infoW, y + 4.5)
  })

  // Summary boxes
  y += 10
  const boxes = [
    ['Spaces', String(fulfillment.spaceCount ?? groups.length)],
    ['Products to fulfill', `${(fulfillment.totalUnits || 0).toLocaleString('en-US')} pcs`],
    ['Location', project.location || '-'],
  ]
  const gap = 3.5
  const boxW = (PAGE_W - 2 * M - gap * (boxes.length - 1)) / boxes.length
  boxes.forEach(([k, v], i) => {
    const x = M + i * (boxW + gap)
    doc.setDrawColor(...LINE)
    doc.setLineWidth(0.25)
    doc.roundedRect(x, y, boxW, 13, 2, 2, 'S')
    label(k, x + 3.5, y + 4.8)
    font(10, 'bold', TEXT)
    doc.text(doc.splitTextToSize(clean(v), boxW - 7)[0], x + 3.5, y + 10)
  })
  y += 21

  // ── One table per space ──
  const tableHead = () => {
    label('Product', COL.product, y)
    label('Material', COL.material, y)
    label('Price', COL.price, y, 'right')
    label('Qty', COL.qty, y, 'center')
    label('Subtotal', COL.subtotal, y, 'right')
    y += 2
    rule(y, INK, 0.45)
    y += 1
  }
  const spaceHead = (g, continued) => {
    const parent = g.parentName ? `${clean(g.parentName)} » ` : ''
    font(9.5, 'normal', MUTED)
    doc.text(parent, M, y)
    const px = M + doc.getTextWidth(parent)
    font(9.5, 'bold', TEXT)
    const name = clean(g.spaceName)
    doc.text(name, px, y)
    font(9.5, 'normal', MUTED)
    const n = g.items.length
    doc.text(continued ? '(continued)' : `(${n} item${n === 1 ? '' : 's'})`, px + doc.getTextWidth(name) + 1.5, y)
    const dims = [
      g.width && g.depth ? `${g.width}m × ${g.depth}m` : '',
    ].filter(Boolean).join('')
    let rx = PAGE_W - M
    if (g.multiplier > 1) {
      font(7.5, 'bold', BRAND)
      const t = `× ${g.multiplier} units`
      doc.text(t, rx, y, { align: 'right' })
      rx -= doc.getTextWidth(t) + (dims ? 1.5 : 0)
      if (dims) {
        font(7.5, 'normal', MUTED)
        doc.text(`${dims}  ·`, rx, y, { align: 'right' })
      }
    } else if (dims) {
      font(7.5, 'normal', MUTED)
      doc.text(dims, rx, y, { align: 'right' })
    }
    y += 6
    tableHead()
  }
  const newPage = () => {
    doc.addPage()
    y = 18
  }

  const measureRow = (row) => {
    font(7.5, 'normal', TEXT)
    const nameLines = doc.splitTextToSize(clean(row.productName), NAME_W)
    const mats = materialsOf(row).map((m) => ({
      ...m,
      lines: doc.splitTextToSize(clean([m.code, m.name].filter(Boolean).join('  ')), MAT_W - 6),
    }))
    const matH = mats.reduce((h, m) => h + Math.max(4.6, m.lines.length * 3.3 + 1.3), 0)
    const prodH = Math.max(IMG, nameLines.length * 3.3 + 4)
    return { nameLines, mats, h: Math.max(prodH, matH) + 5 }
  }

  for (const g of groups) {
    const first = measureRow(g.items[0])
    if (y + 6 + 4 + first.h > BOTTOM) newPage()
    spaceHead(g, false)

    for (const row of g.items) {
      const m = measureRow(row)
      if (y + m.h > BOTTOM) {
        newPage()
        spaceHead(g, true)
      }
      const top = y
      const mid = top + m.h / 2

      // Product: image, name, SKU
      const img = images.get(row.featuredImage)
      const iy = mid - IMG / 2
      doc.setFillColor(...SOFT)
      doc.roundedRect(COL.product, iy, IMG, IMG, 1.5, 1.5, 'F')
      if (img) doc.addImage(img, 'JPEG', COL.product + 0.6, iy + 0.6, IMG - 1.2, IMG - 1.2)
      const tx = COL.product + IMG + 3
      const textH = m.nameLines.length * 3.3 + 3.4
      let ty = mid - textH / 2 + 2.6
      font(7.5, 'normal', TEXT)
      doc.text(m.nameLines, tx, ty)
      ty += m.nameLines.length * 3.3
      font(6.5, 'normal', MUTED)
      doc.text(clean(row.sku), tx, ty)

      // Material: one line per finish with its swatch
      const matH = m.mats.reduce((h, x) => h + Math.max(4.6, x.lines.length * 3.3 + 1.3), 0)
      let my = mid - matH / 2
      for (const mat of m.mats) {
        const h = Math.max(4.6, mat.lines.length * 3.3 + 1.3)
        const sy = my + (h - 3.6) / 2
        const swImg = images.get(mat.imageUrl)
        if (swImg) {
          doc.addImage(swImg, 'JPEG', COL.material, sy, 3.6, 3.6)
        } else {
          doc.setFillColor(...toRgb(mat.color))
          doc.roundedRect(COL.material, sy, 3.6, 3.6, 0.6, 0.6, 'F')
        }
        doc.setDrawColor(220, 220, 220)
        doc.setLineWidth(0.1)
        doc.roundedRect(COL.material, sy, 3.6, 3.6, 0.6, 0.6, 'S')
        const lx = COL.material + 5.5
        let ly = my + h / 2 - ((mat.lines.length - 1) * 3.3) / 2 + 1.1
        mat.lines.forEach((line, i) => {
          if (i === 0 && mat.code && line.startsWith(clean(mat.code))) {
            font(7, 'normal', MUTED)
            const code = clean(mat.code)
            doc.text(code, lx, ly)
            font(7, 'normal', TEXT)
            doc.text(line.slice(code.length), lx + doc.getTextWidth(code), ly)
          } else {
            font(7, 'normal', TEXT)
            doc.text(line, lx, ly)
          }
          ly += 3.3
        })
        my += h
      }

      // Price, quantity (with allocation), subtotal
      font(6, 'normal', MUTED)
      doc.text('Unit price', COL.price, mid - 1.6, { align: 'right' })
      doc.text('Subtotal', COL.subtotal, mid - 1.6, { align: 'right' })
      font(7.5, 'normal', row.unitPrice == null ? MUTED : TEXT)
      doc.text(money(row.unitPrice), COL.price, mid + 1.8, { align: 'right' })
      font(7.5, row.subtotal == null ? 'normal' : 'bold', row.subtotal == null ? MUTED : TEXT)
      doc.text(money(row.subtotal), COL.subtotal, mid + 1.8, { align: 'right' })
      font(8, 'normal', TEXT)
      doc.text(row.totalQuantity.toLocaleString('en-US'), COL.qty, mid + 0.4, { align: 'center' })
      font(5.8, 'normal', MUTED)
      doc.text(
        row.multiplier > 1 ? `${row.perSpaceQty} × ${row.multiplier}` : `${row.perSpaceQty} / unit`,
        COL.qty, mid + 3.6, { align: 'center' },
      )

      y = top + m.h
      rule(y)
    }

    // Space subtotal
    if (y + 7 > BOTTOM) newPage()
    y += 4.6
    font(7.5, 'bold', TEXT)
    doc.text(`${clean(g.spaceName)} subtotal`, M, y)
    doc.text(`${g.totalUnits.toLocaleString('en-US')} pcs`, COL.qty, y, { align: 'center' })
    doc.text(money(g.subtotal), COL.subtotal, y, { align: 'right' })
    y += 10
  }

  // ── Totals and note ──
  if (y + 34 > BOTTOM) newPage()
  y += 2
  const tx = PAGE_W - M - 82
  label('Note', M, y)
  font(7.5, 'normal', MUTED)
  doc.text('Finishes match what was chosen in each space.', M, y + 4.5)
  if (client?.missing) {
    const n = client.missing
    doc.text(
      doc.splitTextToSize(`${n} item${n === 1 ? ' has' : 's have'} no client price yet ("On request") and ${n === 1 ? 'is' : 'are'} not included in the total.`, 88),
      M, y + 8.5,
    )
  }

  font(8, 'normal', MUTED)
  doc.text('Total quantity', tx, y)
  font(8, 'bold', TEXT)
  doc.text(`${(fulfillment.totalUnits || 0).toLocaleString('en-US')} pcs`, PAGE_W - M, y, { align: 'right' })
  y += 3.5
  rule(y, INK, 0.45, tx)
  y += 7
  font(8, 'bold', TEXT)
  doc.text('Estimated project value', tx, y)
  font(6.5, 'normal', MUTED)
  doc.text(priceLabel, tx, y + 3.6)
  font(15, 'normal', BRAND)
  doc.text(money(totalValue), PAGE_W - M, y + 2.4, { align: 'right' })

  y += 14
  rule(y)
  y += 5
  font(7, 'bold', TEXT)
  doc.text('ESTIMATE ONLY', M, y)
  font(7, 'normal', MUTED)
  const cur = currency?.cur_code ? ` in ${currency.cur_code}` : ''
  doc.text(
    doc.splitTextToSize(
      `Prices are estimates${cur} and may change. A formal quotation confirms final pricing, lead times and terms.`,
      PAGE_W - 2 * M,
    ),
    M, y + 3.8,
  )

  // ── Footer on every page ──
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i)
    font(6.5, 'normal', [156, 163, 175])
    doc.text(`${clean(project.name)} · Bill of quantities`, M, PAGE_H - 8)
    doc.text(`Page ${i} of ${pages}`, PAGE_W - M, PAGE_H - 8, { align: 'right' })
  }

  return doc
}

export async function downloadBoqPdf(args) {
  const doc = await buildBoqPdf(args)
  const suffix = args.audience === 'client' ? '-BOQ-client' : '-BOQ'
  const space = args.spaceName ? `-${safeName(args.spaceName)}` : ''
  doc.save(`${safeName(args.project.name)}${space}${suffix}.pdf`)
}
