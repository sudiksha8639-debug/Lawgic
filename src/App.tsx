import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Globe, Mic, Navigation, Package, Shield, Sparkles } from 'lucide-react'
import { runMultiAgentPipeline, type AgentStepResult, type SupportedLanguage } from './lib/agents'
import { buildEvidencePacketZip, toEvidenceItems, type EvidenceItem } from './lib/evidence'
import {
  fallbackNearby,
  fetchNearbyOverpass,
  getBrowserLocation,
  mapsSearchUrl,
  reverseGeocodeNominatim,
  type LatLng,
  type NearbyPlace,
} from './lib/geo'

type SpeechRecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((ev: any) => void) | null
  onerror: ((ev: any) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function langLabel(l: SupportedLanguage) {
  if (l === 'hi') return 'Hindi (हिंदी)'
  if (l === 'hinglish') return 'Hinglish'
  return 'English'
}

function App() {
  const [language, setLanguage] = useState<SupportedLanguage>('hinglish')
  const [narrative, setNarrative] = useState(
    'Mujhe WhatsApp par threats aa rahe hain aur koi fake photos share karne ki dhamki de raha hai.',
  )
  const [locationHint, setLocationHint] = useState<string>('')
  const [pipelineRunning, setPipelineRunning] = useState(false)
  const [pipeline, setPipeline] = useState<AgentStepResult[] | null>(null)
  const [pipelineError, setPipelineError] = useState<string | null>(null)

  const [speechSupported, setSpeechSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const recognizerRef = useRef<SpeechRecognitionLike | null>(null)

  const [evidenceTitle, setEvidenceTitle] = useState('Know Your Rights — Evidence Packet')
  const [evidenceItems, setEvidenceItems] = useState<EvidenceItem[]>([])
  const includedCount = useMemo(
    () => evidenceItems.filter((i) => i.include).length,
    [evidenceItems],
  )

  const [at, setAt] = useState<LatLng | null>(null)
  const [geoLabel, setGeoLabel] = useState<string>('')
  const [nearby, setNearby] = useState<NearbyPlace[]>([])
  const [nearbyStatus, setNearbyStatus] = useState<
    'idle' | 'locating' | 'loading' | 'ready' | 'fallback' | 'error'
  >('idle')
  const [nearbyError, setNearbyError] = useState<string | null>(null)

  useEffect(() => {
    const w = window as any
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
    setSpeechSupported(Boolean(Ctor))
    if (!Ctor) return
    const r: SpeechRecognitionLike = new Ctor()
    r.continuous = true
    r.interimResults = true
    r.onend = () => setListening(false)
    r.onerror = () => setListening(false)
    r.onresult = (ev) => {
      const parts: string[] = []
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i]
        if (!res?.[0]?.transcript) continue
        parts.push(String(res[0].transcript))
      }
      const text = parts.join(' ').trim()
      if (!text) return
      setNarrative((prev) => {
        if (!prev.trim()) return text
        if (prev.trim().endsWith(text)) return prev
        return `${prev.trim()} ${text}`.trim()
      })
    }
    recognizerRef.current = r
    return () => {
      try {
        r.stop()
      } catch {
        // ignore
      }
    }
  }, [])

  useEffect(() => {
    const r = recognizerRef.current
    if (!r) return
    r.lang = language === 'en' ? 'en-IN' : 'hi-IN'
  }, [language])

  async function runPipeline() {
    setPipelineError(null)
    setPipeline(null)
    setPipelineRunning(true)
    try {
      const res = await runMultiAgentPipeline({
        userNarrative: narrative,
        language,
        locationHint: locationHint.trim() || undefined,
      })
      setPipeline(res)
    } catch (e: any) {
      setPipelineError(e?.message || 'Pipeline failed')
    } finally {
      setPipelineRunning(false)
    }
  }

  function toggleListening() {
    const r = recognizerRef.current
    if (!r) return
    if (listening) {
      try {
        r.stop()
      } finally {
        setListening(false)
      }
      return
    }
    setPipeline(null)
    setPipelineError(null)
    setListening(true)
    try {
      r.start()
    } catch {
      setListening(false)
    }
  }

  async function detectNearby() {
    setNearbyError(null)
    setNearbyStatus('locating')
    setNearby([])
    setGeoLabel('')
    try {
      const loc = await getBrowserLocation()
      setAt(loc)
      setNearbyStatus('loading')
      try {
        const place = await reverseGeocodeNominatim(loc)
        const label = [place.city, place.state].filter(Boolean).join(', ') || place.displayName
        setGeoLabel(label)
        if (!locationHint.trim() && label) setLocationHint(label)
      } catch {
        // reverse geocode is best-effort
      }

      try {
        const places = await fetchNearbyOverpass(loc)
        if (!places.length) throw new Error('No results')
        setNearby(places)
        setNearbyStatus('ready')
      } catch {
        setNearby(fallbackNearby(loc))
        setNearbyStatus('fallback')
      }
    } catch (e: any) {
      setNearbyStatus('error')
      setNearbyError(e?.message || 'Unable to fetch location')
      setNearby(fallbackNearby(undefined))
    }
  }

  async function exportEvidence() {
    const complaintDraft = pipeline?.find((s) => s.step === 'draft_complaint')?.output?.draft as
      | string
      | undefined
    const blob = await buildEvidencePacketZip({
      caseTitle: evidenceTitle,
      items: evidenceItems,
      complaintDraft,
    })
    downloadBlob(blob, `evidence-packet-${new Date().toISOString().slice(0, 10)}.zip`)
  }

  return (
    <div className="min-h-screen app-bg">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-zinc-950/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-2xl bg-violet-500/15 border border-violet-400/30">
              <Shield className="h-5 w-5 text-violet-200" />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-semibold text-white">Know Your Rights</div>
              <div className="text-xs text-white/60">Lawgic • functional prototype</div>
            </div>
          </div>
          <nav className="hidden gap-6 text-sm text-white/70 md:flex">
            <a className="hover:text-white" href="#features">
              Features
            </a>
            <a className="hover:text-white" href="#demo">
              Demo
            </a>
            <a className="hover:text-white" href="#hyperlocal">
              Hyperlocal
            </a>
            <a className="hover:text-white" href="#evidence">
              Evidence
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <span className="badge hidden sm:inline-flex">Designer-friendly</span>
            <a className="btn-secondary" href="#demo">
              Try prototype
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20">
        <section className="pt-14 pb-10">
          <div className="grid gap-10 md:grid-cols-12 md:items-end">
            <div className="md:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-white/80">
                <Sparkles className="h-3.5 w-3.5 text-violet-200" />
                Multi-agent legal workflow • voice-first • hyperlocal
              </div>
              <h1 className="mt-4 text-4xl font-semibold tracking-tight text-white md:text-5xl">
                Know Your Rights turns every Indian citizen’s phone into a 24/7 legal companion.
              </h1>
              <p className="mt-4 text-white/70">
                Understanding their situation, explaining their rights, organizing their evidence,
                and connecting them to real help nearby.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                <a className="btn-primary" href="#demo">
                  Launch demo
                </a>
                <a className="btn-ghost text-white/80" href="#features">
                  See what’s included
                </a>
              </div>
            </div>

            <div className="md:col-span-5">
              <div className="glass rounded-2xl p-5">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold text-white">Prototype highlights</div>
                  <span className="badge">Under 60 seconds</span>
                </div>
                <div className="mt-4 grid gap-3">
                  <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                    <Package className="mt-0.5 h-4 w-4 text-violet-200" />
                    <div>
                      <div className="text-sm font-medium text-white">Multi-agent pipeline</div>
                      <div className="text-xs text-white/60">
                        Intake → rights → questions → draft → next actions
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                    <Mic className="mt-0.5 h-4 w-4 text-violet-200" />
                    <div>
                      <div className="text-sm font-medium text-white">Voice + Hindi/Hinglish</div>
                      <div className="text-xs text-white/60">
                        Speak your issue; get responses in your language
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                    <Navigation className="mt-0.5 h-4 w-4 text-violet-200" />
                    <div>
                      <div className="text-sm font-medium text-white">Hyperlocal help</div>
                      <div className="text-xs text-white/60">
                        Nearest police, legal aid, verified advocate
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                    <FileText className="mt-0.5 h-4 w-4 text-violet-200" />
                    <div>
                      <div className="text-sm font-medium text-white">Evidence organizer</div>
                      <div className="text-xs text-white/60">
                        Upload, auto-label, and export a submission-ready packet
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="features" className="scroll-mt-24 py-10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-semibold text-white">Feature set (prototype)</h2>
              <p className="mt-1 text-sm text-white/60">
                Designed for a title slide + a working product walkthrough.
              </p>
            </div>
            <div className="badge">No backend required</div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <div className="glass rounded-2xl p-5">
              <div className="flex items-center gap-2 text-white">
                <Package className="h-4 w-4 text-violet-200" />
                <div className="font-semibold">Multi-Agent System</div>
              </div>
              <p className="mt-3 text-sm text-white/70">
                Rather than a single chatbot, a pipeline of specialized agents owns one step each —
                from understanding your situation to drafting your complaint — so context is
                preserved and outputs stay grounded.
              </p>
            </div>
            <div className="glass rounded-2xl p-5">
              <div className="flex items-center gap-2 text-white">
                <Mic className="h-4 w-4 text-violet-200" />
                <div className="font-semibold">Voice + Regional Language</div>
              </div>
              <p className="mt-3 text-sm text-white/70">
                Speak in Hindi or Hinglish. The prototype captures speech, structures the issue,
                and responds in the same language.
              </p>
            </div>
            <div className="glass rounded-2xl p-5">
              <div className="flex items-center gap-2 text-white">
                <Navigation className="h-4 w-4 text-violet-200" />
                <div className="font-semibold">Hyperlocal Help System</div>
              </div>
              <p className="mt-3 text-sm text-white/70">
                Uses location to surface the nearest police station, legal aid centre, and advocate
                links — turning awareness into action in under 60 seconds.
              </p>
            </div>
            <div className="glass rounded-2xl p-5">
              <div className="flex items-center gap-2 text-white">
                <FileText className="h-4 w-4 text-violet-200" />
                <div className="font-semibold">Evidence Organizer</div>
              </div>
              <p className="mt-3 text-sm text-white/70">
                Upload chats/photos/audio. The prototype auto-categorizes, lets you label and add
                notes, then exports a submission-ready evidence packet (ZIP).
              </p>
            </div>
          </div>
        </section>

        <section id="demo" className="scroll-mt-24 py-10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-semibold text-white">Live demo</h2>
              <p className="mt-1 text-sm text-white/60">
                Speak or type your issue, then run the multi-agent pipeline.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="badge">
                <Globe className="mr-1 h-3.5 w-3.5" />
                {langLabel(language)}
              </span>
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-12">
            <div className="glass rounded-2xl p-5 md:col-span-5">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-white">Input</div>
                <div className="flex items-center gap-2">
                  <select
                    className="input w-auto"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
                  >
                    <option value="hinglish">Hinglish</option>
                    <option value="hi">Hindi</option>
                    <option value="en">English</option>
                  </select>
                  <button
                    className={listening ? 'btn-primary' : 'btn-secondary'}
                    onClick={toggleListening}
                    disabled={!speechSupported}
                    title={speechSupported ? 'Start/stop voice input' : 'Voice not supported'}
                  >
                    <Mic className="h-4 w-4" />
                    {listening ? 'Listening…' : 'Voice'}
                  </button>
                </div>
              </div>

              <label className="mt-4 block text-xs text-white/60">Your situation</label>
              <textarea
                className="input mt-2 min-h-[160px] resize-y"
                value={narrative}
                onChange={(e) => setNarrative(e.target.value)}
                placeholder="Describe what happened…"
              />

              <label className="mt-4 block text-xs text-white/60">Location (optional)</label>
              <input
                className="input mt-2"
                value={locationHint}
                onChange={(e) => setLocationHint(e.target.value)}
                placeholder="e.g., South Delhi / Indore / Kolkata"
              />

              <div className="mt-4 flex flex-wrap gap-2">
                <button className="btn-primary" onClick={runPipeline} disabled={pipelineRunning}>
                  <Sparkles className="h-4 w-4" />
                  {pipelineRunning ? 'Running…' : 'Run pipeline'}
                </button>
                <button
                  className="btn-secondary"
                  onClick={() => {
                    setNarrative('')
                    setPipeline(null)
                    setPipelineError(null)
                  }}
                >
                  Clear
                </button>
              </div>

              {!speechSupported ? (
                <p className="mt-3 text-xs text-white/50">
                  Voice note: Your browser doesn’t expose SpeechRecognition. Typing still works.
                </p>
              ) : (
                <p className="mt-3 text-xs text-white/50">
                  Tip: On Chrome, allow microphone permission for Hindi/Hinglish voice input.
                </p>
              )}
            </div>

            <div className="glass rounded-2xl p-5 md:col-span-7">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-white">Pipeline output</div>
                <div className="badge">Context preserved across agents</div>
              </div>

              {pipelineError ? (
                <div className="mt-4 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-100">
                  {pipelineError}
                </div>
              ) : null}

              {!pipeline ? (
                <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-6 text-sm text-white/60">
                  Run the pipeline to see: issue classification, rights/options, clarifying
                  questions, and a complaint draft.
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  {pipeline.map((step) => (
                    <div key={step.step} className="rounded-2xl border border-white/10 bg-white/5">
                      <div className="flex items-start justify-between gap-4 p-4">
                        <div>
                          <div className="text-sm font-semibold text-white">{step.title}</div>
                          <div className="mt-1 text-xs text-white/60">{step.summary}</div>
                        </div>
                        <span className="badge">{step.step}</span>
                      </div>
                      <div className="border-t border-white/10 p-4">
                        <pre className="max-h-[260px] overflow-auto rounded-xl bg-black/30 p-3 text-xs text-white/80">
                          {JSON.stringify(step.output, null, 2)}
                        </pre>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        <section id="hyperlocal" className="scroll-mt-24 py-10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-semibold text-white">Hyperlocal help</h2>
              <p className="mt-1 text-sm text-white/60">
                Uses your location (if allowed) to surface nearest help.
              </p>
            </div>
            <button className="btn-primary" onClick={detectNearby} disabled={nearbyStatus === 'loading' || nearbyStatus === 'locating'}>
              <Navigation className="h-4 w-4" />
              {nearbyStatus === 'locating'
                ? 'Locating…'
                : nearbyStatus === 'loading'
                  ? 'Searching…'
                  : 'Find nearby help'}
            </button>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-12">
            <div className="glass rounded-2xl p-5 md:col-span-5">
              <div className="text-sm font-semibold text-white">Your location</div>
              <div className="mt-2 text-sm text-white/70">
                {geoLabel ? (
                  <>
                    <div className="text-white">{geoLabel}</div>
                    {at ? (
                      <div className="mt-1 text-xs text-white/50">
                        {at.lat.toFixed(5)}, {at.lng.toFixed(5)}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="text-white/60">Not detected yet.</div>
                )}
              </div>

              {nearbyError ? (
                <div className="mt-4 rounded-xl border border-yellow-400/30 bg-yellow-500/10 p-4 text-sm text-yellow-100">
                  {nearbyError} — showing fallback links.
                </div>
              ) : null}

              <div className="mt-5">
                <div className="text-xs text-white/60">Quick actions</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <a
                    className="btn-secondary"
                    href={mapsSearchUrl('Police station near me', at ?? undefined)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Police station
                  </a>
                  <a
                    className="btn-secondary"
                    href={mapsSearchUrl('Legal aid centre near me', at ?? undefined)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Legal aid
                  </a>
                  <a
                    className="btn-secondary"
                    href={mapsSearchUrl('Advocate near me', at ?? undefined)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Advocate
                  </a>
                </div>
              </div>
            </div>

            <div className="glass rounded-2xl p-5 md:col-span-7">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-white">Nearest results</div>
                <span className="badge">
                  {nearbyStatus === 'ready'
                    ? 'Live'
                    : nearbyStatus === 'fallback'
                      ? 'Fallback'
                      : 'Prototype'}
                </span>
              </div>
              <div className="mt-4 grid gap-3">
                {(nearby.length ? nearby : fallbackNearby(at ?? undefined)).map((p) => (
                  <a
                    key={p.id}
                    className="group flex items-start justify-between gap-4 rounded-xl border border-white/10 bg-white/5 p-4 hover:bg-white/10"
                    href={p.mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <div>
                      <div className="text-sm font-medium text-white">{p.name}</div>
                      <div className="mt-1 text-xs text-white/60">
                        {p.kind.toUpperCase()}
                        {typeof p.distanceKm === 'number' ? ` • ${p.distanceKm} km` : ''}{' '}
                        {p.verified ? ' • verified' : ''}
                      </div>
                      {p.address ? <div className="mt-2 text-xs text-white/50">{p.address}</div> : null}
                    </div>
                    <div className="badge group-hover:border-white/20">Open</div>
                  </a>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="evidence" className="scroll-mt-24 py-10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-semibold text-white">Evidence organizer</h2>
              <p className="mt-1 text-sm text-white/60">
                Upload chats/photos/audio and export a submission-ready packet.
              </p>
            </div>
            <button
              className="btn-primary"
              onClick={exportEvidence}
              disabled={!evidenceItems.length || !includedCount}
              title={!includedCount ? 'Add evidence to export' : 'Download ZIP packet'}
            >
              <Package className="h-4 w-4" />
              Export packet ({includedCount})
            </button>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-12">
            <div className="glass rounded-2xl p-5 md:col-span-5">
              <label className="block text-xs text-white/60">Packet title</label>
              <input
                className="input mt-2"
                value={evidenceTitle}
                onChange={(e) => setEvidenceTitle(e.target.value)}
              />

              <label className="mt-4 block text-xs text-white/60">Upload evidence</label>
              <input
                className="input mt-2"
                type="file"
                multiple
                onChange={(e) => {
                  const files = Array.from(e.target.files || [])
                  if (!files.length) return
                  setEvidenceItems((prev) => [...toEvidenceItems(files), ...prev])
                  e.currentTarget.value = ''
                }}
              />

              <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-white/70">
                Export includes:
                <ul className="mt-2 list-disc pl-5 text-xs text-white/60">
                  <li>manifest.json + manifest.csv</li>
                  <li>printable summary.html</li>
                  <li>your selected files in /evidence</li>
                  <li>complaint_draft.txt (if you ran the pipeline)</li>
                </ul>
              </div>
            </div>

            <div className="glass rounded-2xl p-5 md:col-span-7">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-white">Your evidence</div>
                <span className="badge">{evidenceItems.length} items</span>
              </div>

              {!evidenceItems.length ? (
                <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-6 text-sm text-white/60">
                  Upload screenshots, chats, photos, audio, video, or documents to see automatic
                  categorization and labeling.
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {evidenceItems.map((it) => (
                    <div key={it.id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="badge">{it.kind}</span>
                            <span className="text-sm font-medium text-white">{it.file.name}</span>
                          </div>
                          <div className="mt-1 text-xs text-white/50">
                            {it.file.type || 'unknown type'} • {Math.round(it.file.size / 1024)} KB
                          </div>
                        </div>
                        <label className="flex items-center gap-2 text-xs text-white/70">
                          <input
                            type="checkbox"
                            checked={it.include}
                            onChange={(e) =>
                              setEvidenceItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, include: e.target.checked } : x)),
                              )
                            }
                          />
                          Include
                        </label>
                      </div>

                      <div className="mt-3 grid gap-3 md:grid-cols-2">
                        <div>
                          <label className="block text-xs text-white/60">Label</label>
                          <input
                            className="input mt-2"
                            value={it.label}
                            onChange={(e) =>
                              setEvidenceItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, label: e.target.value } : x)),
                              )
                            }
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-white/60">Notes</label>
                          <input
                            className="input mt-2"
                            value={it.notes}
                            onChange={(e) =>
                              setEvidenceItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, notes: e.target.value } : x)),
                              )
                            }
                            placeholder="Why this matters, what it shows…"
                          />
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          className="btn-ghost text-white/70"
                          onClick={() => setEvidenceItems((prev) => prev.filter((x) => x.id !== it.id))}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        <footer className="mt-10 border-t border-white/10 py-10 text-sm text-white/50">
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div>
              Prototype note: outputs are demo-grade; validate with a qualified advocate for real
              submissions.
            </div>
            <a className="hover:text-white" href="#demo">
              Back to demo
            </a>
          </div>
        </footer>
      </main>
    </div>
  )
}

export default App
