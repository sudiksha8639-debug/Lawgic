import JSZip from 'jszip'

export type EvidenceKind = 'chat' | 'photo' | 'audio' | 'video' | 'document' | 'other'

export type EvidenceItem = {
  id: string
  file: File
  kind: EvidenceKind
  label: string
  notes: string
  capturedAt?: string
  include: boolean
}

export function detectKind(file: File): EvidenceKind {
  const t = file.type || ''
  const name = file.name.toLowerCase()
  if (t.startsWith('image/')) return 'photo'
  if (t.startsWith('audio/')) return 'audio'
  if (t.startsWith('video/')) return 'video'
  if (t === 'application/pdf') return 'document'
  if (/(whatsapp|chat|messages|telegram|signal|dm|sms)/.test(name)) return 'chat'
  if (/\.(txt|doc|docx|rtf)$/.test(name)) return 'document'
  return 'other'
}

export function defaultLabel(file: File, kind: EvidenceKind) {
  const base = file.name.replace(/\.[^.]+$/, '')
  if (kind === 'chat') return `Chat: ${base}`
  if (kind === 'photo') return `Photo: ${base}`
  if (kind === 'audio') return `Audio: ${base}`
  if (kind === 'video') return `Video: ${base}`
  if (kind === 'document') return `Document: ${base}`
  return `Attachment: ${base}`
}

export function toEvidenceItems(files: File[]) {
  const now = Date.now()
  return files.map((file, idx) => {
    const kind = detectKind(file)
    return {
      id: `${now}-${idx}-${Math.random().toString(16).slice(2)}`,
      file,
      kind,
      label: defaultLabel(file, kind),
      notes: '',
      include: true,
    } satisfies EvidenceItem
  })
}

function escapeCsvCell(v: unknown) {
  const s = String(v ?? '')
  if (/[,"\n]/.test(s)) return `"${s.replaceAll('"', '""')}"`
  return s
}

export async function buildEvidencePacketZip(opts: {
  caseTitle: string
  items: EvidenceItem[]
  complaintDraft?: string
}) {
  const zip = new JSZip()
  const included = opts.items.filter((i) => i.include)

  const manifest = included.map((i) => ({
    id: i.id,
    fileName: i.file.name,
    mimeType: i.file.type || 'unknown',
    sizeBytes: i.file.size,
    kind: i.kind,
    label: i.label,
    notes: i.notes,
    capturedAt: i.capturedAt ?? null,
  }))

  zip.file(
    'README.txt',
    [
      `Know Your Rights — Evidence Packet`,
      ``,
      `Case: ${opts.caseTitle || 'Untitled case'}`,
      `Generated: ${new Date().toISOString()}`,
      ``,
      `Contents:`,
      `- manifest.json: machine-readable evidence list`,
      `- manifest.csv: spreadsheet-friendly evidence list`,
      `- summary.html: printable summary page`,
      `- evidence/: your included files`,
      opts.complaintDraft ? `- complaint_draft.txt: editable complaint draft` : null,
    ]
      .filter(Boolean)
      .join('\n'),
  )

  zip.file('manifest.json', JSON.stringify({ caseTitle: opts.caseTitle, manifest }, null, 2))

  const csvHeader = [
    'id',
    'fileName',
    'mimeType',
    'sizeBytes',
    'kind',
    'label',
    'notes',
    'capturedAt',
  ]
  const csvRows = [
    csvHeader.join(','),
    ...manifest.map((r) => csvHeader.map((k) => escapeCsvCell((r as any)[k])).join(',')),
  ].join('\n')
  zip.file('manifest.csv', csvRows)

  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Evidence Summary</title>
    <style>
      body { font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto; margin: 24px; }
      h1 { margin: 0 0 6px; }
      .muted { color: #555; margin: 0 0 18px; }
      table { width: 100%; border-collapse: collapse; }
      th, td { border: 1px solid #ddd; padding: 10px; font-size: 13px; vertical-align: top; }
      th { background: #f6f6f6; text-align: left; }
      code { background: #f3f3f3; padding: 2px 6px; border-radius: 6px; }
    </style>
  </head>
  <body>
    <h1>Evidence Summary</h1>
    <p class="muted">Case: <code>${(opts.caseTitle || 'Untitled case')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')}</code> • Generated: <code>${new Date().toISOString()}</code></p>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Label</th>
          <th>Kind</th>
          <th>File</th>
          <th>Notes</th>
        </tr>
      </thead>
      <tbody>
        ${manifest
          .map(
            (m, idx) => `<tr>
          <td>${idx + 1}</td>
          <td>${String(m.label)
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')}</td>
          <td>${m.kind}</td>
          <td>${String(m.fileName)
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')}</td>
          <td>${String(m.notes || '')
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')}</td>
        </tr>`,
          )
          .join('')}
      </tbody>
    </table>
  </body>
</html>`
  zip.file('summary.html', html)

  if (opts.complaintDraft?.trim()) {
    zip.file('complaint_draft.txt', opts.complaintDraft.trim())
  }

  const evFolder = zip.folder('evidence')
  if (!evFolder) throw new Error('Failed to create evidence folder')

  await Promise.all(
    included.map(async (i) => {
      const buf = await i.file.arrayBuffer()
      evFolder.file(i.file.name, buf)
    }),
  )

  const blob = await zip.generateAsync({ type: 'blob' })
  return blob
}

