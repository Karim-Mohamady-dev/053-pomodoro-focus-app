import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowClockwise,
  BellRinging,
  ChartBar,
  Check,
  GearSix,
  Globe,
  ListChecks,
  Pause,
  Play,
  Plus,
  SkipForward,
  Timer,
  Trash,
} from '@phosphor-icons/react'
import { loadLang, loadStored, saveStored, translate, uid, type Lang } from './lib/i18n'

type Mode = 'focus' | 'short' | 'long'
type Tab = 'timer' | 'tasks' | 'stats' | 'settings'

interface Settings {
  focus: number
  shortBreak: number
  longBreak: number
  sessionsBeforeLong: number
  autoStartBreaks: boolean
  autoStartFocus: boolean
  sound: boolean
}

interface Task {
  id: string
  title: string
  done: boolean
  pomodoros: number
  createdAt: number
}

interface Session {
  id: string
  date: string
  minutes: number
  taskId: string | null
}

const DEFAULT_SETTINGS: Settings = {
  focus: 25,
  shortBreak: 5,
  longBreak: 15,
  sessionsBeforeLong: 4,
  autoStartBreaks: false,
  autoStartFocus: false,
  sound: true,
}

const DEMO_TASKS: Task[] = [
  { id: 'demo-1', title: 'Prepare the weekly report', done: false, pomodoros: 2, createdAt: Date.now() - 86400000 },
  { id: 'demo-2', title: 'Read chapter three', done: false, pomodoros: 0, createdAt: Date.now() - 43200000 },
]

function dayKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatTime(total: number): string {
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function playBeep(): void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctx()
    ;[0, 350, 700].forEach((delay) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = 880
      gain.gain.value = 0.12
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(ctx.currentTime + delay / 1000)
      osc.stop(ctx.currentTime + delay / 1000 + 0.25)
    })
  } catch {
    /* audio unavailable */
  }
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => loadLang('focusly-lang'))
  const t = (key: string) => translate(lang, key)
  const [settings, setSettings] = useState<Settings>(() => loadStored('focusly-settings', DEFAULT_SETTINGS))
  const [tasks, setTasks] = useState<Task[]>(() => loadStored('focusly-tasks', DEMO_TASKS))
  const [sessions, setSessions] = useState<Session[]>(() => loadStored('focusly-sessions', [] as Session[]))
  const [mode, setMode] = useState<Mode>('focus')
  const [secondsLeft, setSecondsLeft] = useState(settings.focus * 60)
  const [running, setRunning] = useState(false)
  const [cycleCount, setCycleCount] = useState(0)
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('timer')
  const [notice, setNotice] = useState('')
  const [newTask, setNewTask] = useState('')
  const [taskError, setTaskError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [draft, setDraft] = useState<Settings>(settings)
  const [settingsError, setSettingsError] = useState('')
  const [settingsSaved, setSettingsSaved] = useState(false)
  const timerRef = useRef<number | null>(null)

  const modeMinutes = mode === 'focus' ? settings.focus : mode === 'short' ? settings.shortBreak : settings.longBreak
  const totalSeconds = modeMinutes * 60
  const progress = totalSeconds > 0 ? 1 - secondsLeft / totalSeconds : 0

  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    saveStored('focusly-lang', lang)
  }, [lang])

  useEffect(() => saveStored('focusly-settings', settings), [settings])
  useEffect(() => saveStored('focusly-tasks', tasks), [tasks])
  useEffect(() => saveStored('focusly-sessions', sessions), [sessions])

  useEffect(() => {
    if (!running) return
    timerRef.current = window.setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1))
    }, 1000)
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
    }
  }, [running])

  useEffect(() => {
    if (secondsLeft !== 0 || !running) return
    setRunning(false)
    if (settings.sound) playBeep()
    if (mode === 'focus') {
      const done: Session = { id: uid(), date: dayKey(new Date()), minutes: settings.focus, taskId: activeTaskId }
      setSessions((prev) => [...prev, done])
      if (activeTaskId) {
        setTasks((prev) => prev.map((task) => (task.id === activeTaskId ? { ...task, pomodoros: task.pomodoros + 1 } : task)))
      }
      const nextCount = cycleCount + 1
      setCycleCount(nextCount)
      const nextMode: Mode = nextCount % settings.sessionsBeforeLong === 0 ? 'long' : 'short'
      setMode(nextMode)
      setSecondsLeft((nextMode === 'long' ? settings.longBreak : settings.shortBreak) * 60)
      setRunning(settings.autoStartBreaks)
      setNotice(t('sessionDone'))
    } else {
      setMode('focus')
      setSecondsLeft(settings.focus * 60)
      setRunning(settings.autoStartFocus)
      setNotice(t('breakDone'))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, running])

  const today = dayKey(new Date())
  const todaySessions = sessions.filter((s) => s.date === today)
  const todayMinutes = todaySessions.reduce((sum, s) => sum + s.minutes, 0)

  const streak = useMemo(() => {
    const dates = new Set(sessions.map((s) => s.date))
    let count = 0
    const d = new Date()
    if (!dates.has(dayKey(d))) d.setDate(d.getDate() - 1)
    while (dates.has(dayKey(d))) {
      count += 1
      d.setDate(d.getDate() - 1)
    }
    return count
  }, [sessions])

  const week = useMemo(() => {
    const out: { label: string; minutes: number }[] = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const key = dayKey(d)
      const minutes = sessions.filter((s) => s.date === key).reduce((sum, s) => sum + s.minutes, 0)
      out.push({ label: d.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', { weekday: 'short' }), minutes })
    }
    return out
  }, [sessions, lang])

  const weekMax = Math.max(30, ...week.map((w) => w.minutes))
  const activeTask = tasks.find((task) => task.id === activeTaskId) ?? null
  const ring = 2 * Math.PI * 120

  function switchMode(next: Mode) {
    setMode(next)
    setRunning(false)
    setNotice('')
    const minutes = next === 'focus' ? settings.focus : next === 'short' ? settings.shortBreak : settings.longBreak
    setSecondsLeft(minutes * 60)
  }

  function addTask() {
    if (!newTask.trim()) {
      setTaskError(t('taskRequired'))
      return
    }
    setTasks((prev) => [...prev, { id: uid(), title: newTask.trim(), done: false, pomodoros: 0, createdAt: Date.now() }])
    setNewTask('')
    setTaskError('')
  }

  function saveSettings() {
    const valid =
      draft.focus >= 1 && draft.focus <= 120 &&
      draft.shortBreak >= 1 && draft.shortBreak <= 120 &&
      draft.longBreak >= 1 && draft.longBreak <= 120 &&
      draft.sessionsBeforeLong >= 2 && draft.sessionsBeforeLong <= 8
    if (!valid) {
      setSettingsError(t('settingsError'))
      setSettingsSaved(false)
      return
    }
    setSettingsError('')
    setSettings(draft)
    setSettingsSaved(true)
    if (!running) setSecondsLeft((mode === 'focus' ? draft.focus : mode === 'short' ? draft.shortBreak : draft.longBreak) * 60)
  }

  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'timer', label: t('tabTimer'), icon: <Timer size={18} /> },
    { id: 'tasks', label: t('tabTasks'), icon: <ListChecks size={18} /> },
    { id: 'stats', label: t('tabStats'), icon: <ChartBar size={18} /> },
    { id: 'settings', label: t('tabSettings'), icon: <GearSix size={18} /> },
  ]

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold">
        {t('skipToContent')}
      </a>
      <header className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 pt-8">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#181818] text-white">
            <Timer size={24} weight="fill" />
          </span>
          <div>
            <p className="title-1 font-semibold">{t('appName')}</p>
            <p className="caption-2 text-neutral-500">{t('appTagline')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
          className="flex items-center gap-2 rounded-full border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold transition-colors duration-300 hover:bg-neutral-100 focus-visible:outline-2"
          aria-label={t('language')}
        >
          <Globe size={18} />
          {lang === 'en' ? t('arabic') : t('english')}
        </button>
      </header>

      <main id="main" className="mx-auto max-w-5xl px-4 pb-16 pt-8">
        <nav className="mb-8 flex flex-wrap gap-2" aria-label={t('tabTimer')}>
          {tabs.map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setTab(tabItem.id)}
              aria-current={tabItem.id === tab ? 'page' : undefined}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors duration-300 ${
                tabItem.id === tab ? 'bg-[#181818] text-white' : 'bg-white text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              {tabItem.icon}
              {tabItem.label}
            </button>
          ))}
        </nav>

        {notice && (
          <div className="mb-6 flex items-center gap-2 rounded-2xl bg-[#d1fae5] px-4 py-3 text-sm font-medium text-[#065f46]" role="status">
            <BellRinging size={18} />
            {notice}
            <button type="button" onClick={() => setNotice('')} className="ms-auto text-xs font-semibold underline">
              {t('close')}
            </button>
          </div>
        )}

        {tab === 'timer' && (
          <section className="rounded-3xl bg-[#181818] px-4 py-12 text-center text-white" aria-label={t('tabTimer')}>
            <h1 className="heading-1 hero-gradient mx-auto max-w-[680px]">{t('modeFocus')}</h1>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {(['focus', 'short', 'long'] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => switchMode(m)}
                  className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors duration-300 ${
                    mode === m ? 'bg-white text-[#181818]' : 'bg-[#272727] text-neutral-300 hover:bg-[#313131]'
                  }`}
                >
                  {m === 'focus' ? t('modeFocus') : m === 'short' ? t('modeShort') : t('modeLong')}
                </button>
              ))}
            </div>

            <div className="relative mx-auto mt-8 h-64 w-64">
              <svg viewBox="0 0 260 260" className="h-full w-full -rotate-90" aria-hidden="true">
                <circle cx="130" cy="130" r="120" fill="none" stroke="#313131" strokeWidth="10" />
                <circle
                  cx="130" cy="130" r="120" fill="none" stroke="#d94848" strokeWidth="10" strokeLinecap="round"
                  strokeDasharray={ring} strokeDashoffset={ring * (1 - progress)}
                  style={{ transition: 'stroke-dashoffset 500ms cubic-bezier(0.22,1,0.36,1)' }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-6xl font-semibold tabular-nums" aria-live="polite">{formatTime(secondsLeft)}</span>
                <span className="caption-2 mt-2 text-neutral-400">
                  {activeTask ? activeTask.title : t('focusSession')}
                </span>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setRunning(!running)}
                className="flex items-center gap-2 rounded-full bg-[#d94848] px-6 py-3 text-base font-semibold text-white transition-colors duration-300 hover:bg-[#a83232]"
              >
                {running ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
                {running ? t('pause') : secondsLeft < totalSeconds ? t('resume') : t('start')}
              </button>
              <button
                type="button"
                onClick={() => switchMode(mode)}
                className="flex items-center gap-2 rounded-full bg-[#272727] px-4 py-3 text-sm font-semibold text-white transition-colors duration-300 hover:bg-[#313131]"
              >
                <ArrowClockwise size={18} />
                {t('reset')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (mode === 'focus') {
                    const nextMode: Mode = (cycleCount + 1) % settings.sessionsBeforeLong === 0 ? 'long' : 'short'
                    switchMode(nextMode)
                  } else {
                    switchMode('focus')
                  }
                }}
                className="flex items-center gap-2 rounded-full bg-[#272727] px-4 py-3 text-sm font-semibold text-white transition-colors duration-300 hover:bg-[#313131]"
              >
                <SkipForward size={18} />
                {t('skip')}
              </button>
            </div>

            <p className="caption-2 mt-8 text-neutral-400">
              {t('sessionsToday')}: {todaySessions.length} · {t('minutesToday')}: {todayMinutes} {t('minutesShort')}
            </p>
          </section>
        )}

        {tab === 'tasks' && (
          <section aria-label={t('tabTasks')}>
            <h2 className="heading-5">{t('tasksTitle')}</h2>
            <p className="body-3 mt-2 text-neutral-600">{t('tasksBody')}</p>
            <p className="caption-4 mt-2 text-neutral-400">{t('demoNote')}</p>
            <form
              className="mt-6 flex flex-col gap-3 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault()
                addTask()
              }}
            >
              <label className="sr-only" htmlFor="new-task">{t('taskPlaceholder')}</label>
              <input
                id="new-task"
                value={newTask}
                onChange={(e) => setNewTask(e.target.value)}
                placeholder={t('taskPlaceholder')}
                className="min-w-0 flex-1 rounded-2xl border border-neutral-300 bg-white px-4 py-3 text-base outline-none focus:border-[#d94848]"
              />
              <button type="submit" className="flex items-center justify-center gap-2 rounded-full bg-[#181818] px-6 py-3 text-base font-semibold text-white transition-colors duration-300 hover:bg-[#313131]">
                <Plus size={18} />
                {t('addTask')}
              </button>
            </form>
            {taskError && <p className="mt-2 text-sm font-medium text-[#a83232]" role="alert">{taskError}</p>}

            {tasks.length === 0 ? (
              <div className="mt-8 rounded-3xl border border-neutral-300 bg-white px-6 py-12 text-center">
                <ListChecks size={32} className="mx-auto text-neutral-400" />
                <p className="title-1 mt-4 font-semibold">{t('noTasks')}</p>
                <p className="body-3 mt-2 text-neutral-600">{t('noTasksBody')}</p>
              </div>
            ) : (
              <ul className="mt-6 space-y-3">
                {tasks.map((task) => (
                  <li key={task.id} className={`flex flex-wrap items-center gap-3 rounded-2xl border bg-white px-4 py-3 ${activeTaskId === task.id ? 'border-[#d94848]' : 'border-neutral-200'}`}>
                    <button
                      type="button"
                      onClick={() => setTasks((prev) => prev.map((item) => (item.id === task.id ? { ...item, done: !item.done } : item)))}
                      aria-label={task.done ? t('markTodo') : t('completed')}
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors duration-300 ${
                        task.done ? 'border-[#047857] bg-[#d1fae5] text-[#065f46]' : 'border-neutral-300 text-neutral-400 hover:border-[#d94848]'
                      }`}
                    >
                      {task.done && <Check size={16} weight="bold" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className={`title-3 font-medium ${task.done ? 'text-neutral-400 line-through' : ''}`}>{task.title}</p>
                      <p className="caption-4 text-neutral-500">
                        {task.pomodoros} {t('pomodoros')}
                        {activeTaskId === task.id ? ` · ${t('activeTask')}` : ''}
                      </p>
                    </div>
                    {activeTaskId !== task.id && !task.done && (
                      <button type="button" onClick={() => setActiveTaskId(task.id)} className="rounded-full bg-[#fdecec] px-3 py-2 text-xs font-semibold text-[#a83232] transition-colors duration-300 hover:bg-[#fadcdc]">
                        {t('setActive')}
                      </button>
                    )}
                    {confirmDelete === task.id ? (
                      <span className="flex items-center gap-2">
                        <button type="button" onClick={() => { setTasks((prev) => prev.filter((item) => item.id !== task.id)); setConfirmDelete(null); if (activeTaskId === task.id) setActiveTaskId(null) }} className="rounded-full bg-[#a83232] px-3 py-2 text-xs font-semibold text-white">
                          {t('delete')}
                        </button>
                        <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-full bg-neutral-100 px-3 py-2 text-xs font-semibold">
                          {t('cancel')}
                        </button>
                      </span>
                    ) : (
                      <button type="button" onClick={() => setConfirmDelete(task.id)} aria-label={t('delete')} className="rounded-full p-2 text-neutral-400 transition-colors duration-300 hover:bg-neutral-100 hover:text-[#a83232]">
                        <Trash size={18} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {tab === 'stats' && (
          <section aria-label={t('tabStats')}>
            <h2 className="heading-5">{t('tabStats')}</h2>
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
              {[
                { label: t('sessionsToday'), value: String(todaySessions.length) },
                { label: t('minutesToday'), value: String(todayMinutes) },
                { label: t('currentStreak'), value: `${streak} ${t('days')}` },
              ].map((stat) => (
                <div key={stat.label} className="rounded-3xl border border-neutral-200 bg-white px-6 py-8">
                  <p className="text-4xl font-semibold tabular-nums">{stat.value}</p>
                  <p className="caption-2 mt-2 text-neutral-500">{stat.label}</p>
                </div>
              ))}
            </div>
            <div className="mt-6 rounded-3xl border border-neutral-200 bg-white px-6 py-8">
              <h3 className="title-1 font-semibold">{t('weekTitle')}</h3>
              <p className="caption-2 mt-1 text-neutral-500">{t('totalSessions')}: {sessions.length}</p>
              {sessions.length === 0 ? (
                <div className="mt-8 text-center">
                  <ChartBar size={32} className="mx-auto text-neutral-400" />
                  <p className="title-3 mt-4 font-medium">{t('noSessionsYet')}</p>
                  <p className="body-3 mt-2 text-neutral-600">{t('noSessionsBody')}</p>
                </div>
              ) : (
                <div className="mt-8 flex items-end gap-3" style={{ height: 160 }}>
                  {week.map((day) => (
                    <div key={day.label} className="flex flex-1 flex-col items-center gap-2">
                      <span className="caption-4 tabular-nums text-neutral-500">{day.minutes}</span>
                      <div
                        className="w-full max-w-12 rounded-t-lg bg-[#d94848] transition-all duration-500"
                        style={{ height: `${Math.max(4, (day.minutes / weekMax) * 120)}px` }}
                        title={`${day.label}: ${day.minutes} ${t('minutesShort')}`}
                      />
                      <span className="caption-4 text-neutral-500">{day.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {tab === 'settings' && (
          <section aria-label={t('tabSettings')}>
            <h2 className="heading-5">{t('settingsTitle')}</h2>
            <div className="mt-6 grid grid-cols-1 gap-4 rounded-3xl border border-neutral-200 bg-white px-6 py-8 sm:grid-cols-2">
              {[
                { label: t('focusMinutes'), value: draft.focus, set: (v: number) => setDraft({ ...draft, focus: v }) },
                { label: t('shortMinutes'), value: draft.shortBreak, set: (v: number) => setDraft({ ...draft, shortBreak: v }) },
                { label: t('longMinutes'), value: draft.longBreak, set: (v: number) => setDraft({ ...draft, longBreak: v }) },
                { label: t('sessionsBeforeLong'), value: draft.sessionsBeforeLong, set: (v: number) => setDraft({ ...draft, sessionsBeforeLong: v }) },
              ].map((field) => (
                <div key={field.label}>
                  <label className="title-3 font-medium">{field.label}</label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={field.value}
                    onChange={(e) => field.set(Number(e.target.value))}
                    className="mt-2 w-full rounded-2xl border border-neutral-300 bg-white px-4 py-3 text-base outline-none focus:border-[#d94848]"
                  />
                </div>
              ))}
              <label className="flex items-center gap-3 rounded-2xl border border-neutral-200 px-4 py-3">
                <input type="checkbox" checked={draft.autoStartBreaks} onChange={(e) => setDraft({ ...draft, autoStartBreaks: e.target.checked })} className="h-5 w-5 accent-[#d94848]" />
                <span className="body-5">{t('autoBreaks')}</span>
              </label>
              <label className="flex items-center gap-3 rounded-2xl border border-neutral-200 px-4 py-3">
                <input type="checkbox" checked={draft.autoStartFocus} onChange={(e) => setDraft({ ...draft, autoStartFocus: e.target.checked })} className="h-5 w-5 accent-[#d94848]" />
                <span className="body-5">{t('autoFocus')}</span>
              </label>
              <label className="flex items-center gap-3 rounded-2xl border border-neutral-200 px-4 py-3 sm:col-span-2">
                <input type="checkbox" checked={draft.sound} onChange={(e) => setDraft({ ...draft, sound: e.target.checked })} className="h-5 w-5 accent-[#d94848]" />
                <span className="body-5">{t('sound')}</span>
              </label>
            </div>
            {settingsError && <p className="mt-4 text-sm font-medium text-[#a83232]" role="alert">{settingsError}</p>}
            {settingsSaved && <p className="mt-4 text-sm font-medium text-[#065f46]" role="status">{t('settingsSaved')}</p>}
            <button type="button" onClick={saveSettings} className="mt-6 rounded-full bg-[#181818] px-6 py-3 text-base font-semibold text-white transition-colors duration-300 hover:bg-[#313131]">
              {t('saveSettings')}
            </button>
          </section>
        )}
      </main>

      <footer className="border-t border-neutral-200 py-8 text-center">
        <p className="caption-2 text-neutral-500">{t('footerNote')}</p>
      </footer>
    </div>
  )
}
