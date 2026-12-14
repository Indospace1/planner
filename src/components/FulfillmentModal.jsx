import React, { useEffect, useState } from 'react'
import {
  Box,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  FileText,
  Download,
  Layers,
  LayoutGrid,
  Loader2,
  Package,
  Send,
  X,
} from 'lucide-react'
import { formatCurrency } from '../services/authService'
import { downloadBoqPdf } from '../utils/boqPdf'

export default function FulfillmentModal({
  isOpen,
  project,
  user,
  fulfillment,
  onClose,
}) {
  const [mergedSent, setMergedSent] = useState(false)
  const [sentSpaceIds, setSentSpaceIds] = useState({})
  const [groupMode, setGroupMode] = useState('space') // 'space' | 'sku'
  const [pdfBusy, setPdfBusy] = useState('') // '' | 'user' | 'client'
  const [pdfError, setPdfError] = useState('')
  const [spacePdf, setSpacePdf] = useState('') // spaceId being built
  const [boqMenu, setBoqMenu] = useState(null) // { id, top, right } of the open per-space BOQ menu

  useEffect(() => {
    setMergedSent(false)
    setSentSpaceIds({})
    setPdfError('')
  }, [project?.id])

  // Esc closes the dialog, like the other dialogs.
  useEffect(() => {
    if (!isOpen) return undefined
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (boqMenu) setBoqMenu(null)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose, boqMenu])

  if (!isOpen || !project) return null

  const spaceGroups = fulfillment.spaceGroups || []

  const handleSendSpaceQuotation = (space) => {
    setSentSpaceIds((prev) => ({ ...prev, [space.spaceId]: true }))
  }

  const handleMergeAndSendQuotation = () => {
    const allSent = {}
    spaceGroups.forEach((sp) => {
      if (sp.items.length > 0) {
        allSent[sp.spaceId] = true
      }
    })
    setSentSpaceIds(allSent)
    setMergedSent(true)
  }

  const currency = user?.currency || null

  // PDF laid out by space, like the triconville.com order page (src/utils/boqPdf.js).
  // 'user': designer/architect price. 'client': public_archi price, for sending to the client.
  const handleDownloadPdf = async (audience) => {
    setPdfBusy(audience)
    setPdfError('')
    try {
      await downloadBoqPdf({ project, user, fulfillment, currency, audience })
    } catch (err) {
      console.error('BOQ PDF failed', err)
      setPdfError("The PDF couldn't be made. Try again.")
    } finally {
      setPdfBusy('')
    }
  }

  // BOQ for one space: the same PDF, built from that space alone.
  const handleSpacePdf = async (space, audience) => {
    setBoqMenu(null)
    setSpacePdf(space.spaceId)
    setPdfError('')
    try {
      await downloadBoqPdf({
        project,
        user,
        currency,
        audience,
        spaceName: space.parentName ? `${space.parentName} ${space.spaceName}` : space.spaceName,
        fulfillment: {
          spaceGroups: [space],
          rows: space.items,
          totalValue: space.subtotal,
          totalUnits: space.totalUnits,
          spaceCount: 1,
        },
      })
    } catch (err) {
      console.error('Space BOQ PDF failed', err)
      setPdfError("The PDF couldn't be made. Try again.")
    } finally {
      setSpacePdf('')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/80 backdrop-blur-sm p-4">
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-6 py-4 bg-slate-50/70 dark:bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                Project fulfillment &amp; wishlist BOQ
              </div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {project.name}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Group View Toggle */}
            <div className="flex items-center rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => setGroupMode('space')}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                  groupMode === 'space'
                    ? 'bg-slate-900 dark:bg-slate-700 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                By space
              </button>
              <button
                type="button"
                onClick={() => setGroupMode('sku')}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                  groupMode === 'sku'
                    ? 'bg-slate-900 dark:bg-slate-700 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                By SKU
              </button>
            </div>

            <button
              onClick={onClose}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* KPI Summary Strip */}
        <div className="grid grid-cols-3 gap-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40 px-6 py-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3 shadow-2xs">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Spaces / sub-spaces
            </div>
            <div className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-white">
              {fulfillment.spaceCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3 shadow-2xs">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Total products to fulfill
            </div>
            <div className="mt-1 font-display text-xl font-bold text-amber-600 dark:text-amber-400">
              {fulfillment.totalUnits.toLocaleString()} pcs
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3 shadow-2xs">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Estimated project value
            </div>
            <div className="mt-1 font-display text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {formatCurrency(fulfillment.totalValue, currency)}
            </div>
          </div>
        </div>

        {/* Line Items Table */}
        <div className="flex-1 overflow-y-auto p-6" onScroll={() => boqMenu && setBoqMenu(null)}>
          {fulfillment.rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No products in this project yet. Open a space and add some from the catalog.
            </div>
          ) : groupMode === 'space' ? (
            <div className="space-y-4">
              {spaceGroups.map((space) => (
                <div
                  key={space.spaceId}
                  className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 shadow-2xs"
                >
                  {/* Space Allocation Section Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Package className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <div className="flex items-center gap-1.5 text-xs">
                        {space.parentName && (
                          <>
                            <span className="text-slate-500 dark:text-slate-400">
                              {space.parentName}
                            </span>
                            <span className="text-slate-400 dark:text-slate-600">
                              ›
                            </span>
                          </>
                        )}
                        <span className="font-display font-bold text-slate-900 dark:text-white">
                          {space.spaceName}
                        </span>
                      </div>
                      {space.width && space.depth && (
                        <span className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          {space.width}m × {space.depth}m
                        </span>
                      )}
                      {space.multiplier > 1 && (
                        <span className="rounded-md border border-amber-300/80 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          × {space.multiplier} Units
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <span className="font-semibold text-amber-700 dark:text-amber-300">
                        {space.totalUnits.toLocaleString()} pcs
                      </span>
                      <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-700" />
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {formatCurrency(space.subtotal, currency)}
                      </span>
                      {space.items.length > 0 && (
                        <>
                          <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-700" />
                          <div>
                            <button
                              type="button"
                              title="Download the BOQ for this space"
                              aria-haspopup="menu"
                              aria-expanded={boqMenu?.id === space.spaceId}
                              disabled={Boolean(spacePdf) || Boolean(pdfBusy)}
                              onClick={(e) => {
                                // Fixed position from the button, so the card's overflow-hidden can't clip it.
                                const r = e.currentTarget.getBoundingClientRect()
                                setBoqMenu((m) => (m?.id === space.spaceId
                                  ? null
                                  : { id: space.spaceId, top: r.bottom + 4, right: window.innerWidth - r.right }))
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer shadow-2xs"
                            >
                              {spacePdf === space.spaceId
                                ? <Loader2 className="h-3 w-3 animate-spin" />
                                : <FileText className="h-3 w-3" />}
                              {spacePdf === space.spaceId ? 'Preparing…' : 'BOQ'}
                              <ChevronDown className="h-3 w-3 opacity-60" />
                            </button>
                            {boqMenu?.id === space.spaceId && (
                              <>
                                <div className="fixed inset-0 z-[60]" onClick={() => setBoqMenu(null)} />
                                <div
                                  role="menu"
                                  style={{ top: boqMenu.top, right: boqMenu.right }}
                                  className="fixed z-[61] w-48 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1 shadow-lg"
                                >
                                  {[
                                    { audience: 'user', label: 'BOQ (.pdf)', hint: 'Your designer price' },
                                    { audience: 'client', label: 'Client BOQ (.pdf)', hint: 'Client price' },
                                  ].map(({ audience, label, hint }) => (
                                    <button
                                      key={audience}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => handleSpacePdf(space, audience)}
                                      className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                    >
                                      <Download className="mt-0.5 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                                      <span>
                                        <span className="block text-[11px] font-semibold text-slate-800 dark:text-slate-100">{label}</span>
                                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">{hint}</span>
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </>
                            )}
                          </div>
                          {sentSpaceIds[space.spaceId] ? (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Quotation sent
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSendSpaceQuotation(space)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-white dark:bg-emerald-500/10 hover:bg-emerald-600 hover:border-emerald-600 hover:text-white dark:hover:bg-emerald-500 dark:hover:text-slate-950 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 transition cursor-pointer shadow-2xs"
                            >
                              <Send className="h-3 w-3" />
                              Send quotation
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {space.items.length === 0 ? (
                    <div className="px-4 py-4 text-xs text-slate-400 dark:text-slate-500 italic">
                      No products in this space yet.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/40 dark:bg-slate-950/40 text-[11px] text-slate-400 dark:text-slate-500 border-b border-slate-100 dark:border-slate-800/70">
                        <tr>
                          <th className="px-4 py-2">Product &amp; finish</th>
                          <th className="px-4 py-2 text-right">Allocation</th>
                          <th className="px-4 py-2 text-right">Total qty</th>
                          <th className="px-4 py-2 text-right">Unit price</th>
                          <th className="px-4 py-2 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {space.items.map((row) => (
                          <tr
                            key={row.key}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition"
                          >
                            <td className="px-4 py-3 align-top">
                              <div className="flex items-start gap-2.5">
                                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 shadow-2xs">
                                  {row.featuredImage ? (
                                    <img
                                      src={row.featuredImage}
                                      alt={row.productName}
                                      loading="lazy"
                                      className="h-full w-full object-contain"
                                    />
                                  ) : (
                                    <Box className="h-4 w-4 text-slate-400 dark:text-slate-600" />
                                  )}
                                </div>
                                <div>
                                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                                    {row.productName}
                                  </div>
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                    <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                                      {row.sku}
                                    </span>{' '}
                                    · <span>{row.finishLabel || row.color}</span>
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right align-top text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {row.multiplier > 1
                                ? `${row.perSpaceQty} / unit × ${row.multiplier}`
                                : `${row.perSpaceQty} / unit`}
                            </td>
                            <td className="px-4 py-3 text-right align-top font-bold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                              {row.totalQuantity.toLocaleString()} pcs
                            </td>
                            <td className="px-4 py-3 text-right align-top text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {formatCurrency(row.unitPrice, currency)}
                            </td>
                            <td className="px-4 py-3 text-right align-top font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                              {formatCurrency(row.subtotal, currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950/80 text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-3">Product &amp; finish</th>
                    <th className="px-4 py-3">Space allocation breakdown</th>
                    <th className="px-4 py-3 text-right">Total qty</th>
                    <th className="px-4 py-3 text-right">Unit price</th>
                    <th className="px-4 py-3 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 bg-white dark:bg-slate-900/40">
                  {fulfillment.rows.map((row) => (
                    <tr
                      key={row.key}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
                    >
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex items-start gap-2.5">
                          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 shadow-2xs">
                            {row.featuredImage ? (
                              <img
                                src={row.featuredImage}
                                alt={row.productName}
                                loading="lazy"
                                className="h-full w-full object-contain"
                              />
                            ) : (
                              <Box className="h-4 w-4 text-slate-400 dark:text-slate-600" />
                            )}
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {row.productName}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                                {row.sku}
                              </span>{' '}
                              · <span>{row.finishLabel || row.color}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap gap-1.5">
                          {row.breakdown.map((b) => (
                            <span
                              key={b.spaceId}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-950/80 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300"
                            >
                              <Package className="h-3 w-3 text-amber-600 dark:text-amber-400/80" />
                              <span>{b.spaceLabel}:</span>
                              <strong className="text-slate-900 dark:text-white">
                                {b.multiplier > 1
                                  ? `${b.perSpaceQty} × ${b.multiplier} = ${b.totalQty}`
                                  : b.totalQty}
                              </strong>
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-bold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                        {row.totalQuantity.toLocaleString()} pcs
                      </td>
                      <td className="px-4 py-3.5 text-right align-top text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatCurrency(row.unitPrice, currency)}
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {formatCurrency(row.subtotal, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 px-6 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Account:{' '}
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {user?.fullname || user?.name}
            </span>
            {user?.company ? ` (${user.company})` : ''} · Finishes match what you chose in each space.
          </div>

          <div className="flex items-center gap-2.5">
            {pdfError && (
              <span role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                {pdfError}
              </span>
            )}
            {[
              { audience: 'user', label: 'BOQ (.pdf)', title: 'Your designer price' },
              { audience: 'client', label: 'Client BOQ (.pdf)', title: 'Client price, to send to your client' },
            ].map(({ audience, label, title }) => (
              <button
                key={audience}
                type="button"
                title={title}
                onClick={() => handleDownloadPdf(audience)}
                disabled={Boolean(pdfBusy) || fulfillment.rows.length === 0}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer"
              >
                {pdfBusy === audience ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                {pdfBusy === audience ? 'Preparing PDF…' : label}
              </button>
            ))}

            {mergedSent ? (
              <div className="flex items-center gap-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/20 border border-emerald-300 dark:border-emerald-500/40 px-4 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                Merged quotation sent
              </div>
            ) : (
              <button
                type="button"
                disabled={fulfillment.rows.length === 0}
                onClick={handleMergeAndSendQuotation}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-600 dark:bg-emerald-500 hover:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white dark:text-slate-950 transition cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                Merge &amp; send quotation
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
