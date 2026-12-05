import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Apple, BookOpen, CalendarDays, ChefHat, Check, ChevronDown, LoaderCircle, CircleDollarSign, ReceiptText, Edit3, Trash2, Heart,
  CookingPot, Leaf, LogOut, Plus, Search, Settings2, ShoppingBasket,
  Sparkles, Sprout, Store, Warehouse, X, Smartphone, Tablet,
} from 'lucide-react'
import type { Session, User } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import ReceiptScanner from './components/ReceiptScanner'
import RecipeDetails from './components/RecipeDetails'
import ManualPriceForm from './components/ManualPriceForm'
import IngredientPicker from './components/IngredientPicker'
import FoodPicker from './components/FoodPicker'
import PantryEditor, { type PantryChanges } from './components/PantryEditor'
import AlexaPanel from './components/AlexaPanel'
import RecipeSummary, { recipeMinutes } from './components/RecipeSummary'
import { groupForMeal, recipeGroups } from './lib/recipeGroups'
import { compareMatches, isAlmost, matchRecipeToPantry, missingText } from './lib/pantryMatch'
import { weekExpiries } from './lib/expiry'
import { fetchCookidooImages, fetchPantryIdeas, saveIdeaAsRecipe } from './lib/pantryIdeasClient'
import { cleanCourses, ideaCourses, pickByCourse, type IdeaCourse, type PantryIdea } from './lib/pantryIdeas'
import { baseKey, canSplitToOne, estimateCost, estimateRecipeCost, formatAmount, fromBase, instructionSteps, niceAmount, sameKind, splitOrganic, splitToOne, toBase, type CostLine } from './lib/kitchen'
import { retailerCards, retailerName } from './lib/retailers'
import { compareAisles, foodCategories } from './lib/categories'
import { completeRecipeWithAi, estimateHistamine, QuotaError, saveHistamineEstimate } from './lib/recipeAiClient'
import { HISTAMINE_VERSION } from './lib/recipeAi'
import { formatScore, recipeHealth, weekHealth, WEEK_GOALS, type HealthResult } from './lib/health'
import { recipeMatches } from './lib/recipeSearch'
import { breakfastSections, weekGroups, type QuickItem } from './lib/quickPicks'
import QuickPick from './components/QuickPick'
import { shrinkImage } from './lib/image'
import { localISO } from './lib/dates'

type Tab = 'overview' | 'planner' | 'shopping' | 'pantry' | 'cook' | 'foods' | 'recipes' | 'prices' | 'receipts' | 'settings'
type Household = { id: string; name: string }
type Settings = {
  weekly_budget: number
  histamine_low_enabled: boolean
  tomato_free_enabled: boolean
  cream_free_enabled: boolean
  vegetable_rich_enabled: boolean
  dietary_notes: string | null
  prefer_organic?: boolean
}
type PlanCheck = { id: string; item_key: string; checked: boolean; hidden: boolean }
type ShoppingItem = { id: string; name: string; quantity: number | null; unit: string | null; aisle: string | null; checked: boolean; estimated_price: number | null; actual_price: number | null }
type PantryItem = { id: string; name: string; quantity: number | null; unit: string | null; best_before: string | null; storage_location: string | null; food_item_id: string | null; is_organic?: boolean | null }
type FoodItem = { id: string; name: string; normalized_name: string; category: string; default_unit: string | null; notes: string | null; source_name: string; is_staple?: boolean | null; typical_package_quantity?: number | null; typical_package_unit?: string | null
  nutr_kcal?: number | null; nutr_protein?: number | null; nutr_fat?: number | null; nutr_sat_fat?: number | null; nutr_carbs?: number | null; nutr_sugar?: number | null; nutr_fiber?: number | null; nutr_salt?: number | null; nutrition_source?: string | null; grams_per_piece?: number | null }
type FoodPrice = { id: string; food_item_id: string; retailer_code: string; price_eur: number; package_quantity: number | null; package_unit: string | null; unit_price_eur: number | null; unit_label: string | null; price_type: string; source_name: string; source_url: string | null; observed_at: string; is_organic?: boolean | null }
type Meal = { id: string; meal_date: string; meal_type: string; custom_title: string | null; recipe_id: string | null; servings: number; food_item_id: string | null; quantity: number | null; unit: string | null; cooked_at: string | null }
type RecipeIngredient = { id: string; food_item_id: string | null; name: string; quantity: number | null; unit: string | null; aisle: string | null; is_optional: boolean; ai_added?: boolean | null }
type Recipe = { id: string; title: string; description: string | null; source_type?: string | null; source_url?: string | null; servings: number; prep_minutes: number | null; cook_minutes: number | null; notes: string | null; instructions?: unknown; histamine_score?: number | null; histamine_note?: string | null; histamine_version?: number | null; rating?: number | null; photo_path?: string | null; image_url?: string | null; category?: string | null; recipe_ingredients?: RecipeIngredient[] }


// Version und Build an einer Stelle (Nick: bei jedem Update anpassen und im Chat bestätigen).
const APP_VERSION = '0.3.65'
const APP_BUILD = '05.12.26-BY'

// 0.3.56 (Nick): auf dem Handy unten nur Übersicht, Wochenplan, Einkauf, Was kochen? und „Mehr“ – der Rest liegt unter „Mehr“.
const phoneNav: Tab[] = ['overview', 'planner', 'shopping', 'cook']
const nav: { id: Tab; label: string; short?: string; icon: typeof CalendarDays }[] = [
  { id: 'overview', label: 'Übersicht', icon: Sprout },
  { id: 'planner', label: 'Wochenplan', icon: CalendarDays },
  { id: 'shopping', label: 'Einkaufsliste', short: 'Einkauf', icon: ShoppingBasket },
  { id: 'receipts', label: 'Bon scannen', icon: ReceiptText },
  { id: 'pantry', label: 'Vorrat', icon: Warehouse },
  { id: 'cook', label: 'Was kochen?', icon: ChefHat },
  { id: 'foods', label: 'Nahrungsmittel', icon: Apple },
  { id: 'recipes', label: 'Rezepte', icon: BookOpen },
  { id: 'prices', label: 'Preise', icon: Store },
]

const euro = (n: number) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n)
const todayISO = () => localISO()
const mondayISO = (date = new Date()) => {
  const d = new Date(date)
  const day = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - day)
  return localISO(d)
}
const weekDates = (start: string) => Array.from({ length: 7 }, (_, i) => {
  const d = new Date(start + 'T12:00:00')
  d.setDate(d.getDate() + i)
  return d
})
const shortDate = (d: Date) => new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit' }).format(d)
const friendlyError = (error: unknown) => error instanceof Error ? error.message : 'Das hat gerade nicht geklappt.'
const mealLabel = (type: string) => (({ breakfast: 'Frühstück', lunch: 'Mittagessen', dinner: 'Abendessen', week: 'Ganze Woche' } as Record<string, string>)[type] ?? type)
// Sortierung für Rezeptliste und Rezept-Auswahl im Wochenplan. Rezepte ohne Wert stehen immer am Ende.
type PanelKey = 'budget' | 'week' | 'health' | 'newRecipe' | 'pantryAdd' | 'foodAdd' | 'mealAdd'
type RecipeSort = 'standard' | 'health-desc' | 'health-asc' | 'histamine-desc' | 'histamine-asc' | 'rating-desc' | 'rating-asc' | 'cost-asc' | 'cost-desc' | 'time-asc' | 'time-desc'
const recipeSortOptions: [RecipeSort, string][] = [
  ['standard', 'Standard (neueste zuerst)'],
  ['health-desc', 'Gesundheitswert absteigend (gesündeste zuerst)'],
  ['health-asc', 'Gesundheitswert aufsteigend'],
  ['histamine-desc', 'Histamin absteigend (10 → 1, histaminarm zuerst)'],
  ['histamine-asc', 'Histamin aufsteigend (1 → 10)'],
  ['rating-desc', 'Eure Bewertung absteigend (beste zuerst)'],
  ['rating-asc', 'Eure Bewertung aufsteigend'],
  ['cost-asc', 'Preis pro Portion aufsteigend (günstigste zuerst)'],
  ['cost-desc', 'Preis pro Portion absteigend'],
  ['time-asc', 'Zeit aufsteigend (schnellste zuerst)'],
  ['time-desc', 'Zeit absteigend'],
]
const mealTypeValue = (label: string) => (({ Frühstück: 'breakfast', Mittagessen: 'lunch', Abendessen: 'dinner' } as Record<string, string>)[label] ?? 'dinner')

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [tab, setTab] = useState<Tab>('overview')
  const [household, setHousehold] = useState<Household | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [shopping, setShopping] = useState<ShoppingItem[]>([])
  const [shoppingView, setShoppingView] = useState<'check' | 'edit' | 'recipes'>('check')
  const [planChecks, setPlanChecks] = useState<PlanCheck[]>([])
  const [aiProgress, setAiProgress] = useState('')
  const [recipeSort, setRecipeSort] = useState<RecipeSort>('standard')
  // Wochenplan: Rezept-Auswahl beim Eintragen eines Gerichts (Übersicht wie die Rezeptliste, mit Suche und Sortierung).
  const [mealRecipeId, setMealRecipeId] = useState<string | null>(null)
  const [recipePickerOpen, setRecipePickerOpen] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  const [pickerSort, setPickerSort] = useState<RecipeSort>('standard')
  // Rezept-Gruppen: Filter in der Rezeptliste ('' = alle) und in der Auswahl im Wochenplan (vorgewählt nach Mahlzeit).
  const [recipeGroupFilter, setRecipeGroupFilter] = useState('')
  // 0.3.58: Suche in der Rezeptliste – bleibt beim Tab-Wechsel stehen, bis die App neu lädt (Nick)
  const [recipeSearch, setRecipeSearch] = useState('')
  const [pickerGroup, setPickerGroup] = useState<string>(groupForMeal('dinner'))
  // Wochenplan: „Budget dieser Woche“ und „Für die ganze Woche“ einklappbar – standardmäßig zu, pro Gerät gemerkt.
  const [planCollapsed, setPlanCollapsed] = useState<Record<PanelKey, boolean>>(() => { const all: Record<PanelKey, boolean> = { budget: true, week: true, health: true, newRecipe: true, pantryAdd: true, foodAdd: true, mealAdd: true }; try { return { ...all, ...JSON.parse(localStorage.getItem('blankmann-plan-collapsed') || '{}') } } catch { return all } })
  const togglePlanPanel = (key: PanelKey) => setPlanCollapsed(current => { const next = { ...current, [key]: !current[key] }; try { localStorage.setItem('blankmann-plan-collapsed', JSON.stringify(next)) } catch { /* nur Komfort */ } return next })
  const [moreOpen, setMoreOpen] = useState(false)
  const [recipeMenuId, setRecipeMenuId] = useState<string | null>(null)
  // Grundausstattung (Salz, Backpulver …) auf der Einkaufsliste: eigene Gruppe am Ende, standardmäßig zu (pro Gerät gemerkt).
  const [staplesOpen, setStaplesOpen] = useState(() => { try { return localStorage.getItem('blankmann-staples-open') === '1' } catch { return false } })
  const toggleStaples = () => setStaplesOpen(open => { try { localStorage.setItem('blankmann-staples-open', open ? '0' : '1') } catch { /* nur Komfort */ } return !open })
  const goTo = (target: Tab) => { setTab(target); setMoreOpen(false); setError(''); setNotice(''); setDetails(null) }
  const planToggleProps = (key: PanelKey) => ({ role: 'button', tabIndex: 0, 'aria-expanded': !planCollapsed[key], onClick: () => togglePlanPanel(key), onKeyDown: (e: { key: string; preventDefault: () => void }) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePlanPanel(key) } } })
  const openPanel = (key: PanelKey) => setPlanCollapsed(current => { if (!current[key]) return current; const next = { ...current, [key]: false }; try { localStorage.setItem('blankmann-plan-collapsed', JSON.stringify(next)) } catch { /* nur Komfort */ } return next })
  // Wochenplan (0.3.49): „+“ je Tag, „⋯“-Menü je Gericht, Formular „Mahlzeit eintragen“ mit vorgewähltem Tag/Mahlzeit
  const [dayAdd, setDayAdd] = useState<string | null>(null)
  const [mealMenuId, setMealMenuId] = useState<string | null>(null)
  const [mealDefaults, setMealDefaults] = useState<{ date: string; type: string; n: number }>({ date: '', type: 'dinner', n: 0 })
  // 0.3.60: Mahlzeit-Art im Formular merken – bei Frühstück gibt es „Frühstück zusammenstellen“
  const [mealFormType, setMealFormType] = useState('dinner')
  const [breakfastOpen, setBreakfastOpen] = useState(false)
  const openMealForm = (date: string, type: string) => { setMealDefaults(current => ({ date, type, n: current.n + 1 })); setMealFormType(type); setBreakfastOpen(false); setPickerGroup(groupForMeal(type)); openPanel('mealAdd'); setDayAdd(null); window.setTimeout(() => document.getElementById('meal-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60) }
  // 0.3.56 (Nick): „Anlegen“ zugeklappt nur als schmale Zeile „+ Titel“.
  const addPanelHead = (key: PanelKey, title: string) => <div className="panel-head panel-toggle add-panel-head" {...planToggleProps(key)}><h2>{planCollapsed[key] && <Plus size={17}/>}{title}</h2><span className="panel-chevron"><ChevronDown size={18}/></span></div>
  const [pantry, setPantry] = useState<PantryItem[]>([])
  const [foods, setFoods] = useState<FoodItem[]>([])
  const [foodPrices, setFoodPrices] = useState<FoodPrice[]>([])
  const [foodSearch, setFoodSearch] = useState('')
  // 0.3.49: Gruppe/Grundausstattung erst nach ✎; Vorrat nach Lagerort gruppiert (zuklappbar, pro Gerät gemerkt)
  const [editingFoodId, setEditingFoodId] = useState<string | null>(null)
  const [editingPantryId, setEditingPantryId] = useState<string | null>(null)
  // „Was kochen?“ (0.3.50): Vorschläge aus dem Vorrat – eigene Rezepte und KI-Ideen (nur auf Knopfdruck)
  const [cookGroup, setCookGroup] = useState('')
  const [cookShow, setCookShow] = useState(12)
  const [almostShow, setAlmostShow] = useState(5)
  const [cookSort, setCookSort] = useState<RecipeSort>('standard')
  // 0.3.57: Fortschritt der einmaligen Histamin-Neuschätzung (mit Nachkommastelle) im Hintergrund
  const [histamineRun, setHistamineRun] = useState<{ done: number; total: number; paused?: boolean } | null>(null)
  const [ideas, setIdeas] = useState<PantryIdea[] | null>(null)
  const [ideasBusy, setIdeasBusy] = useState(false)
  const [ideasError, setIdeasError] = useState('')
  // 0.3.62 (Nick): welche Gänge die KI suchen soll – auch mehrere, pro Gerät gemerkt.
  const [courses, setCourses] = useState<IdeaCourse[]>(() => { try { const saved = JSON.parse(localStorage.getItem('blankmann-idea-courses') || 'null'); return saved === null ? ['Hauptgericht'] : cleanCourses(saved) } catch { return ['Hauptgericht'] } })
  const toggleCourse = (course: IdeaCourse) => setCourses(current => { const next = ideaCourses.filter(c => c === course ? !current.includes(c) : current.includes(c)); try { localStorage.setItem('blankmann-idea-courses', JSON.stringify(next)) } catch { /* nur Komfort */ } return next })
  const [savedIdeas, setSavedIdeas] = useState<Record<string, string>>({})
  const [pantryCollapsed, setPantryCollapsed] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('blankmann-pantry-collapsed') || '[]') as string[] } catch { return [] } })
  const togglePantryGroup = (name: string) => setPantryCollapsed(current => { const next = current.includes(name) ? current.filter(n => n !== name) : [...current, name]; try { localStorage.setItem('blankmann-pantry-collapsed', JSON.stringify(next)) } catch { /* nur Komfort */ } return next })
  // Zugeklappte Gruppen im Katalog – pro Gerät gemerkt.
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('blankmann-food-collapsed') || '[]') as string[] } catch { return [] } })
  const saveCollapsed = (next: string[]) => { setCollapsedGroups(next); try { localStorage.setItem('blankmann-food-collapsed', JSON.stringify(next)) } catch { /* nur Komfort */ } }
  const [meals, setMeals] = useState<Meal[]>([])
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})
  // Rezeptfotos liegen privat; für die Anzeige gibt es zeitlich begrenzte Links (nur für neue Fotos neu angefordert).
  const photoPaths = recipes.map(r => r.photo_path).filter((p): p is string => Boolean(p)).sort().join('|')
  useEffect(() => {
    const client = supabase
    const missing = photoPaths ? photoPaths.split('|').filter(path => !photoUrls[path]) : []
    if (!client || !missing.length) return
    client.storage.from('recipe-photos').createSignedUrls(missing, 60 * 60 * 12).then(({ data }) => {
      const fresh: Record<string, string> = {}
      for (const item of data ?? []) if (item.path && item.signedUrl) fresh[item.path] = item.signedUrl
      if (Object.keys(fresh).length) setPhotoUrls(current => ({ ...current, ...fresh }))
    })
  }, [photoPaths]) // eslint-disable-line react-hooks/exhaustive-deps
  const [editingMealId, setEditingMealId] = useState<string | null>(null)
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null)
  const [newRecipePicker, setNewRecipePicker] = useState(0)
  const [details, setDetails] = useState<{ recipeId: string; mealId: string | null } | null>(null)
  const [slotForm, setSlotForm] = useState<string | null>(null)
  const [weekStart, setWeekStart] = useState(mondayISO())
  const [listId, setListId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [visualTheme, setVisualTheme] = useState<'nick' | 'sophia'>(() => {
    try { return localStorage.getItem('blankmann-visual-theme') === 'sophia' ? 'sophia' : 'nick' } catch { return 'nick' }
  })
  const [deviceMode, setDeviceMode] = useState<'auto' | 'phone' | 'tablet'>(() => {
    try {
      const saved = localStorage.getItem('blankmann-device-mode')
      return saved === 'phone' || saved === 'tablet' ? saved : 'auto'
    } catch { return 'auto' }
  })

  useEffect(() => {
    try { localStorage.setItem('blankmann-device-mode', deviceMode) } catch { /* storage unavailable */ }
  }, [deviceMode])

  useEffect(() => {
    try { localStorage.setItem('blankmann-visual-theme', visualTheme) } catch { /* storage unavailable */ }
  }, [visualTheme])

  const refreshHousehold = useCallback(async (user: User) => {
    if (!supabase) return
    const { data: member, error: memberError } = await supabase.from('household_members')
      .select('household_id, households(id,name)').eq('user_id', user.id).limit(1).maybeSingle()
    if (memberError) throw memberError
    const h = (member as any)?.households
    if (!h) { setHousehold(null); return }
    const active = Array.isArray(h) ? h[0] : h
    setHousehold({ id: active.id, name: active.name })
    const { data: prefs, error: prefsError } = await supabase.from('household_settings').select('*').eq('household_id', active.id).maybeSingle()
    if (prefsError) throw prefsError
    setSettings(prefs as Settings | null)
  }, [])

  const refreshData = useCallback(async () => {
    if (!supabase || !household) return
    const { data: lists, error: listError } = await supabase.from('shopping_lists').select('id')
      .eq('household_id', household.id).eq('status', 'open').order('created_at', { ascending: false }).limit(1)
    if (listError) throw listError
    let activeList = lists?.[0]
    if (!activeList) {
      const created = await supabase.from('shopping_lists').insert({ household_id: household.id, title: 'Wocheneinkauf', status: 'open' }).select('id').single()
      if (created.error) throw created.error
      activeList = created.data
    }
    setListId(activeList.id)
    const [shop, stock, plan, recipeRows, foodRows, priceRows, checks] = await Promise.all([
      supabase.from('shopping_list_items').select('*').eq('shopping_list_id', activeList.id).order('created_at'),
      supabase.from('pantry_items').select('*').eq('household_id', household.id).order('best_before', { ascending: true, nullsFirst: false }),
      supabase.from('weekly_plans').select('id').eq('household_id', household.id).eq('week_start', weekStart).maybeSingle(),
      supabase.from('recipes').select('id,title,description,source_type,source_url,servings,prep_minutes,cook_minutes,notes,instructions,histamine_score,histamine_note,histamine_version,rating,photo_path,image_url,category,recipe_ingredients(id,food_item_id,name,quantity,unit,aisle,is_optional,ai_added)').eq('household_id', household.id).order('created_at', { ascending: false }),
      supabase.from('household_foods').select('id,name,normalized_name,category,default_unit,notes,source_name,is_staple,typical_package_quantity,typical_package_unit,nutr_kcal,nutr_protein,nutr_fat,nutr_sat_fat,nutr_carbs,nutr_sugar,nutr_fiber,nutr_salt,nutrition_source,grams_per_piece').eq('household_id', household.id).order('category').order('name'),
      supabase.from('household_food_prices').select('id,food_item_id,retailer_code,price_eur,package_quantity,package_unit,unit_price_eur,unit_label,price_type,source_name,source_url,observed_at,is_organic').eq('household_id', household.id).order('observed_at', { ascending: false }),
      supabase.from('shopping_plan_checks').select('id,item_key,checked,hidden').eq('household_id', household.id).eq('week_start', weekStart),
    ])
    if (shop.error) throw shop.error
    if (stock.error) throw stock.error
    if (plan.error) throw plan.error
    if (recipeRows.error) throw recipeRows.error
    if (foodRows.error) throw foodRows.error
    if (priceRows.error) throw priceRows.error
    if (checks.error) throw checks.error
    setPlanChecks((checks.data ?? []) as PlanCheck[])
    setFoods((foodRows.data ?? []) as FoodItem[])
    setFoodPrices((priceRows.data ?? []) as FoodPrice[])
    setRecipes((recipeRows.data ?? []) as Recipe[])
    setShopping((shop.data ?? []) as ShoppingItem[])
    setPantry((stock.data ?? []) as PantryItem[])
    if (plan.data) {
      const entries = await supabase.from('meal_plan_entries').select('*').eq('weekly_plan_id', plan.data.id).order('meal_date')
      if (entries.error) throw entries.error
      setMeals((entries.data ?? []) as Meal[])
    } else setMeals([])
  }, [household, weekStart])

  useEffect(() => {
    if (!supabase) { setAuthReady(true); return }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthReady(true) })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      if (!next) { setHousehold(null); setSettings(null) }
    })
    return () => listener.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (session?.user) refreshHousehold(session.user).catch(e => setError(friendlyError(e)))
  }, [session, refreshHousehold])

  useEffect(() => {
    if (household) refreshData().catch(e => setError(friendlyError(e)))
  }, [household, refreshData])

  useEffect(() => {
    const client = supabase
    if (!client || !household) return
    // 0.3.52: Änderungen kurz sammeln (z. B. viele Rezeptbilder hintereinander) → nur einmal neu laden
    let refreshTimer: number | undefined
    const soon = () => { window.clearTimeout(refreshTimer); refreshTimer = window.setTimeout(() => { void refreshData() }, 700) }
    const channel = client.channel('blankmann-household-' + household.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_list_items', filter: 'household_id=eq.' + household.id }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pantry_items', filter: 'household_id=eq.' + household.id }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meal_plan_entries', filter: 'household_id=eq.' + household.id }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recipes', filter: 'household_id=eq.' + household.id }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'household_foods', filter: 'household_id=eq.' + household.id }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_plan_checks', filter: 'household_id=eq.' + household.id }, soon)
      .subscribe()
    return () => { window.clearTimeout(refreshTimer); client.removeChannel(channel) }
  }, [household, refreshData])

  // 0.3.52 (Nick): Cookidoo-Bilder einmalig im Hintergrund holen – nur verlinkt; '' = kein Bild gefunden.
  // Blockt Cookidoo die Abrufe, pausiert die App 12 Stunden (pro Gerät), statt es ständig neu zu versuchen.
  const imageRun = useRef(false)
  useEffect(() => {
    const client = supabase
    if (!client || !household || !session || imageRun.current) return
    const missing = recipes.filter(r => r.source_type === 'cookidoo' && r.image_url == null && !r.photo_path)
    if (!missing.length) return
    try { if (Number(localStorage.getItem('blankmann-cookidoo-images-paused') || 0) > Date.now()) return } catch { /* nur Komfort */ }
    imageRun.current = true
    void (async () => {
      for (let i = 0; i < missing.length; i += 8) {
        const batch = missing.slice(i, i + 8)
        let result: { images: Record<string, string | null>; blocked: number }
        try { result = await fetchCookidooImages(batch.map(r => r.id), session.access_token) } catch { break }
        for (const [id, url] of Object.entries(result.images)) await client.from('recipes').update({ image_url: url ?? '' }).eq('id', id).eq('household_id', household.id).is('image_url', null)
        setRecipes(current => current.map(r => r.id in result.images ? { ...r, image_url: result.images[r.id] ?? '' } : r))
        if (result.blocked >= batch.length) { try { localStorage.setItem('blankmann-cookidoo-images-paused', String(Date.now() + 12 * 3600000)) } catch { /* nur Komfort */ } break }
      }
    })()
  }, [recipes, household, session])

  // 0.3.57 (Nick 24.11.2026): Histamin aller Rezepte einmalig mit Nachkommastelle neu schätzen – im Hintergrund,
  // 4 Rezepte je KI-Anfrage. Von Hand gesetzte Werte bleiben (auch die Datenbank-Abfrage prüft das).
  // Ist das kostenlose KI-Tageskontingent aufgebraucht, pausiert die App bis 1 Uhr nachts (pro Gerät) und macht dann weiter.
  const histamineRunning = useRef(false)
  useEffect(() => {
    if (!supabase || !household || !session || histamineRunning.current) return
    // 0.3.59: Version 3 = mit fester Regel für Histamin-Freisetzer & Co. (Erdbeeren, Zitrus …) → alle einmal neu
    const todo = recipes.filter(r => Number(r.histamine_version ?? 0) < HISTAMINE_VERSION && r.histamine_note !== 'Von Hand gesetzt' && (r.recipe_ingredients ?? []).length > 0)
    if (!todo.length) return
    const total = todo.length
    try { if (Number(localStorage.getItem('blankmann-histamine-paused') || 0) > Date.now()) { setHistamineRun({ done: 0, total, paused: true }); return } } catch { /* nur Komfort */ }
    histamineRunning.current = true
    setHistamineRun({ done: 0, total })
    void (async () => {
      let done = 0
      for (let i = 0; i < todo.length; i += 4) {
        const batch = todo.slice(i, i + 4)
        let results: Awaited<ReturnType<typeof estimateHistamine>>
        try { results = await estimateHistamine(batch.map(r => r.id), session.access_token) } catch (error) {
          if (error instanceof QuotaError) {
            const resume = new Date(); resume.setUTCHours(24, 5, 0, 0)
            try { localStorage.setItem('blankmann-histamine-paused', String(resume.getTime())) } catch { /* nur Komfort */ }
            setHistamineRun({ done, total, paused: true })
          } else setHistamineRun(null)
          return
        }
        const saved = new Map<string, { score: number | null; note: string | null }>()
        for (const estimate of results) { try { if (await saveHistamineEstimate(estimate, household.id)) saved.set(estimate.id, estimate) } catch { /* nächstes Mal */ } }
        done += batch.length
        setRecipes(current => current.map(r => { const e = saved.get(r.id); return e ? { ...r, histamine_score: e.score, histamine_note: e.note, histamine_version: HISTAMINE_VERSION } : r }))
        setHistamineRun({ done, total })
      }
      window.setTimeout(() => setHistamineRun(null), 12000)
    })()
  }, [recipes, household, session])

  const budget = Number(settings?.weekly_budget ?? 100)
  // „Bio bevorzugen“ (Einstellungen): Schätzungen rechnen mit Bio-Preisen, sonst mit normalen (Mittelwert über die Märkte).
  const priceOptions = { preferOrganic: Boolean(settings?.prefer_organic) }

  async function signOut() { await supabase?.auth.signOut() }

  if (!isSupabaseConfigured || !supabase) return <SetupScreen />
  if (!authReady) return <div className="loading-screen"><div className="brand-mark">B.</div><p>BLANKMANN wird vorbereitet …</p></div>
  if (!session) return <AuthScreen />
  if (!household) return <HouseholdSetup user={session.user} onCreated={async () => refreshHousehold(session.user)} />

  // „Was kochen?“: Rezept in den Wochenplan (Formular mit Rezept vorgewählt, heute bzw. Wochenanfang, Abendessen)
  function planRecipe(recipe: Recipe) {
    const today = todayISO()
    const date = today >= weekStart && today <= localISO(days[6]) ? today : weekStart
    setMealRecipeId(recipe.id); setRecipePickerOpen(false); setTab('planner')
    openMealForm(date, recipe.category === 'Frühstück & Müsli' ? 'breakfast' : 'dinner')
  }
  async function loadIdeas() {
    if (!household || !session || !courses.length) return
    setIdeasBusy(true); setIdeasError('')
    try { setIdeas(await fetchPantryIdeas(household.id, session.access_token, courses)) }
    catch (e) { setIdeasError(e instanceof Error ? e.message : String(e)) }
    finally { setIdeasBusy(false) }
  }
  async function saveIdea(idea: PantryIdea) {
    if (!household || !session) return
    setBusy(true); setError('')
    try { const id = await saveIdeaAsRecipe(idea, household.id, session.user.id); setSavedIdeas(current => ({ ...current, [idea.title]: id })); setNotice('„' + idea.title + '“ ist jetzt in eurer Rezeptliste.'); await refreshData() }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }

  async function addShoppingItem(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!supabase || !household || !listId) return
    const formElement = e.currentTarget
    const form = new FormData(formElement)
    const name = String(form.get('name') ?? '').trim()
    if (!name) return
    setBusy(true); setError('')
    const result = await supabase.from('shopping_list_items').insert({
      household_id: household.id, shopping_list_id: listId, name, normalized_name: name.toLocaleLowerCase('de-DE').trim(), quantity: form.get('quantity') ? Number(form.get('quantity')) : null,
      unit: String(form.get('unit') || '') || null, aisle: String(form.get('aisle') || 'Sonstiges'), checked: false,
    })
    setBusy(false)
    if (result.error) { setError(result.error.message); return }
    formElement.reset(); await refreshData()
  }

  async function toggleShopping(item: ShoppingItem) {
    if (!supabase) return
    const { error: updateError } = await supabase.from('shopping_list_items').update({ checked: !item.checked }).eq('id', item.id)
    if (updateError) setError(updateError.message); else await refreshData()
  }

  async function addPantryItem(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!supabase || !household) return
    const formElement = e.currentTarget
    const form = new FormData(formElement)
    const split = splitOrganic(String(form.get('name') ?? '').trim())
    const name = split.base
    if (!name) return
    // Bio ist ein Merkmal: „Bio Eier“ wird als „Eier“ (Bio) gespeichert und zählt für Rezepte wie normale Eier.
    const food = foods.find(f => baseKey(f.name) === baseKey(name))
    const { error: insertError } = await supabase.from('pantry_items').insert({
      household_id: household.id, name: food?.name ?? name, food_item_id: food?.id ?? null, is_organic: split.organic || form.get('is_organic') === 'on', quantity: form.get('quantity') ? Number(form.get('quantity')) : null,
      unit: String(form.get('unit') || '') || null, best_before: String(form.get('best_before') || '') || null,
      storage_location: String(form.get('storage_location') || 'Vorratsschrank'),
    })
    if (insertError) setError(insertError.message); else { formElement.reset(); await refreshData() }
  }

  async function addMeal(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const currentUser = session?.user
    if (!supabase || !household || !currentUser) return
    const formElement = e.currentTarget
    const form = new FormData(formElement)
    const recipeId = String(form.get('recipe_id') || '') || null
    const selectedRecipe = recipeId ? recipes.find(r => r.id === recipeId) : null
    const title = String(form.get('title') ?? '').trim() || selectedRecipe?.title || ''
    if (!title) return
    setBusy(true); setError('')
    let plan = await supabase.from('weekly_plans').select('id').eq('household_id', household.id).eq('week_start', weekStart).maybeSingle()
    if (plan.error) { setBusy(false); setError(plan.error.message); return }
    if (!plan.data) {
      const created = await supabase.from('weekly_plans').insert({ household_id: household.id, week_start: weekStart, budget, created_by: currentUser.id }).select('id').single()
      if (created.error) { setBusy(false); setError(created.error.message); return }
      plan = { data: created.data, error: null } as typeof plan
    }
    const { error: mealError } = await supabase.from('meal_plan_entries').insert({
      household_id: household.id, weekly_plan_id: plan.data!.id, meal_date: String(form.get('meal_date')),
      meal_type: mealTypeValue(String(form.get('meal_type'))), custom_title: title, recipe_id: recipeId, servings: Number(form.get('servings') || 2),
    })
    setBusy(false)
    if (mealError) setError(mealError.message); else { formElement.reset(); setMealRecipeId(null); setRecipePickerOpen(false); setPickerSearch(''); setPickerGroup(groupForMeal('dinner')); await refreshData() }
  }

  async function ensureWeeklyPlan(userId: string): Promise<string | null> {
    if (!supabase || !household) return null
    const plan = await supabase.from('weekly_plans').select('id').eq('household_id', household.id).eq('week_start', weekStart).maybeSingle()
    if (plan.error) { setError(plan.error.message); return null }
    if (plan.data) return plan.data.id as string
    const created = await supabase.from('weekly_plans').insert({ household_id: household.id, week_start: weekStart, budget, created_by: userId }).select('id').single()
    if (created.error) { setError(created.error.message); return null }
    return created.data.id as string
  }

  // Einzelnes Nahrungsmittel einplanen: in einer Mahlzeit (Tag + Frühstück/Mittag/Abend) oder für die ganze Woche.
  async function addFoodEntry(e: FormEvent<HTMLFormElement>, date: string, type: string) {
    e.preventDefault()
    const currentUser = session?.user
    if (!supabase || !household || !currentUser) return
    const formElement = e.currentTarget
    const form = new FormData(formElement)
    const name = String(form.get('food') || '').trim().toLocaleLowerCase('de-DE')
    const food = foods.find(f => f.name.toLocaleLowerCase('de-DE') === name)
    if (!food) { setError('Bitte ein Nahrungsmittel aus der Vorschlagsliste wählen – neue Nahrungsmittel unter „Nahrungsmittel“ anlegen.'); return }
    const quantityText = String(form.get('quantity') || '').replace(',', '.').trim()
    const quantity = quantityText ? Number(quantityText) : null
    if (quantity !== null && (!Number.isFinite(quantity) || quantity <= 0)) { setError('Bitte eine gültige Menge eintragen oder das Feld leer lassen.'); return }
    const unit = String(form.get('unit') || '').trim() || food.default_unit || null
    setBusy(true); setError('')
    const planId = await ensureWeeklyPlan(currentUser.id)
    if (!planId) { setBusy(false); return }
    const { error: insertError } = await supabase.from('meal_plan_entries').insert({
      household_id: household.id, weekly_plan_id: planId, meal_date: date, meal_type: type, custom_title: food.name, recipe_id: null,
      food_item_id: food.id, quantity, unit, servings: 1,
    })
    setBusy(false)
    if (insertError) { setError(insertError.message); return }
    formElement.reset(); setSlotForm(null); setNotice(food.name + ' eingeplant.'); await refreshData()
  }

  // 0.3.60: mehrere Nahrungsmittel auf einmal eintragen (Schnellauswahl Frühstück / Woche)
  async function addFoodEntries(items: QuickItem<FoodItem>[], date: string, type: string): Promise<boolean> {
    const currentUser = session?.user
    if (!supabase || !household || !currentUser || !items.length) return false
    setBusy(true); setError('')
    const planId = await ensureWeeklyPlan(currentUser.id)
    if (!planId) { setBusy(false); return false }
    const { error: insertError } = await supabase.from('meal_plan_entries').insert(items.map(item => ({
      household_id: household.id, weekly_plan_id: planId, meal_date: date, meal_type: type, custom_title: item.food.name, recipe_id: null,
      food_item_id: item.food.id, quantity: item.quantity, unit: item.unit, servings: 1,
    })))
    setBusy(false)
    if (insertError) { setError(insertError.message); return false }
    setSlotForm(null)
    setNotice(items.length === 1 ? items[0].food.name + ' eingeplant.' : items.length + ' Nahrungsmittel eingeplant: ' + items.map(i => i.food.name).join(', ') + '.')
    await refreshData()
    return true
  }
  const mealFormDate = () => { const form = document.getElementById('meal-form') as HTMLFormElement | null; return String((form ? new FormData(form).get('meal_date') : '') || weekStart) }

  // Abhaken im Gesamteinkauf: manuelle Artikel direkt, Artikel aus dem Wochenplan über shopping_plan_checks (pro Woche).
  async function toggleGroup(group: ShoppingGroup) {
    if (!supabase || !household) return
    const next = !group.checked
    if (group.manualRows.length) {
      const { error: updateError } = await supabase.from('shopping_list_items').update({ checked: next }).in('id', group.manualRows.map(row => row.id)).eq('household_id', household.id)
      if (updateError) { setError(updateError.message); return }
    }
    if (group.fromPlan) {
      const { error: checkError } = await supabase.from('shopping_plan_checks').upsert({ household_id: household.id, week_start: weekStart, item_key: group.key, checked: next, hidden: false, updated_at: new Date().toISOString() }, { onConflict: 'household_id,week_start,item_key' })
      if (checkError) { setError(checkError.message); return }
    }
    await refreshData()
  }

  async function deleteCheckedShopping() {
    if (!supabase || !household) return
    const checked = visibleShopping.filter(group => group.checked)
    if (!checked.length) return
    const label = checked.length === 1 ? 'das Element „' + checked[0].name + '“' : 'die ' + checked.length + ' abgehakten Elemente'
    if (!window.confirm('Sicher, dass du ' + label + ' von der Einkaufsliste löschen willst? Artikel aus dem Wochenplan werden für diese Woche ausgeblendet.')) return
    const manualIds = checked.flatMap(group => group.manualRows.map(row => row.id))
    if (manualIds.length) {
      const { error: deleteError } = await supabase.from('shopping_list_items').delete().in('id', manualIds).eq('household_id', household.id)
      if (deleteError) { setError(deleteError.message); return }
    }
    const planned = checked.filter(group => group.fromPlan)
    if (planned.length) {
      const { error: hideError } = await supabase.from('shopping_plan_checks').upsert(planned.map(group => ({ household_id: household.id, week_start: weekStart, item_key: group.key, checked: true, hidden: true, updated_at: new Date().toISOString() })), { onConflict: 'household_id,week_start,item_key' })
      if (hideError) { setError(hideError.message); return }
    }
    setNotice(checked.length + ' abgehakte Artikel entfernt.'); await refreshData()
  }

  async function showHiddenShopping() {
    if (!supabase || !household) return
    const { error: updateError } = await supabase.from('shopping_plan_checks').update({ hidden: false, checked: false, updated_at: new Date().toISOString() }).eq('household_id', household.id).eq('week_start', weekStart).eq('hidden', true)
    if (updateError) setError(updateError.message); else await refreshData()
  }

  // Bearbeiten im Gesamteinkauf: fehlende Mengen dort eintragen, wo sie herkommen (Rezept, eingeplantes Nahrungsmittel, manueller Artikel).
  const readAmount = (form: FormData) => {
    const text = String(form.get('quantity') || '').replace(',', '.').trim()
    const quantity = text ? Number(text) : null
    return { quantity: quantity !== null && Number.isFinite(quantity) && quantity > 0 ? quantity : null, invalid: Boolean(text) && !(Number(text) > 0), unit: String(form.get('unit') || '').trim() || null }
  }
  async function saveIngredientAmount(e: FormEvent<HTMLFormElement>, ingredientId: string) {
    e.preventDefault()
    if (!supabase || !household) return
    const amount = readAmount(new FormData(e.currentTarget))
    if (amount.invalid || amount.quantity === null) { setError('Bitte eine Menge über 0 eintragen.'); return }
    const { error: updateError } = await supabase.from('recipe_ingredients').update({ quantity: amount.quantity, unit: amount.unit }).eq('id', ingredientId).eq('household_id', household.id)
    if (updateError) setError(updateError.message); else { setNotice('Menge im Rezept gespeichert.'); await refreshData() }
  }
  async function saveFoodEntryAmount(e: FormEvent<HTMLFormElement>, mealId: string) {
    e.preventDefault()
    if (!supabase || !household) return
    const amount = readAmount(new FormData(e.currentTarget))
    if (amount.invalid || amount.quantity === null) { setError('Bitte eine Menge über 0 eintragen.'); return }
    const { error: updateError } = await supabase.from('meal_plan_entries').update({ quantity: amount.quantity, unit: amount.unit }).eq('id', mealId).eq('household_id', household.id)
    if (updateError) setError(updateError.message); else { setNotice('Menge im Wochenplan gespeichert.'); await refreshData() }
  }
  async function saveManualItem(e: FormEvent<HTMLFormElement>, item: ShoppingItem) {
    e.preventDefault()
    if (!supabase || !household) return
    const amount = readAmount(new FormData(e.currentTarget))
    if (amount.invalid) { setError('Bitte eine gültige Menge eintragen oder das Feld leer lassen.'); return }
    const { error: updateError } = await supabase.from('shopping_list_items').update({ quantity: amount.quantity, unit: amount.unit }).eq('id', item.id).eq('household_id', household.id)
    if (updateError) setError(updateError.message); else { setNotice(item.name + ' gespeichert.'); await refreshData() }
  }
  async function deleteShoppingItem(item: ShoppingItem) {
    if (!supabase || !household || !window.confirm('Sicher, dass du das Element „' + item.name + '“ von der Einkaufsliste löschen willst?')) return
    const { error: deleteError } = await supabase.from('shopping_list_items').delete().eq('id', item.id).eq('household_id', household.id)
    if (deleteError) setError(deleteError.message); else await refreshData()
  }

  // KI ergänzt Anleitung + fehlende Mengen (einzeln nach dem Anlegen oder für alle unvollständigen Rezepte).
  const recipeIncomplete = (recipe: Recipe) => !instructionSteps(recipe.instructions).length || (recipe.recipe_ingredients ?? []).some(i => i.quantity === null) || recipe.prep_minutes === null || recipe.cook_minutes === null || !recipe.histamine_score
  async function completeRecipes(targets: Recipe[]) {
    if (!household || !session || !targets.length) return
    setError('')
    let done = 0
    let added = 0
    const failures: string[] = []
    for (const recipe of targets) {
      setAiProgress('KI ergänzt „' + recipe.title + '“ (' + (done + 1) + ' von ' + targets.length + ') …')
      // Neue Anleitung → die KI darf auch fehlende Zutaten/Gewürze ergänzen (markiert mit „KI“).
      try { const result = await completeRecipeWithAi(recipe.id, household.id, session.access_token, !instructionSteps(recipe.instructions).length); added += result.added.length; done++ }
      catch (aiError) { failures.push(recipe.title + ': ' + friendlyError(aiError)); if (/nicht verbunden|Tageskontingent/.test(friendlyError(aiError))) break }
    }
    setAiProgress('')
    await refreshData()
    if (done) setNotice(done + ' Rezept(e) mit KI ergänzt (Anleitung, fehlende Mengen, Kochzeiten und Histaminwert' + (added ? ', ' + added + ' zusätzliche Zutat(en)/Gewürze – mit „KI“ markiert, beim Bearbeiten entfernbar' : '') + '). Alles bleibt bearbeitbar.')
    if (failures.length) setError('KI-Ergänzung nicht möglich – ' + failures.join(' · '))
  }

  // Tab „Preise“: gespeicherten Preis auf 1 Stück runterrechnen (z. B. 2 Stk für 3,00 € → 1 Stk für 1,50 €).
  async function splitExistingPrice(price: FoodPrice, foodName: string) {
    if (!supabase || !household) return
    const quantity = Number(price.package_quantity)
    if (!canSplitToOne(quantity, price.package_unit)) return
    const one = splitToOne(Number(price.price_eur), quantity, price.package_unit)
    const { error: updateError } = await supabase.from('household_food_prices').update({ price_eur: one.price, package_quantity: 1, package_unit: one.unit }).eq('id', price.id).eq('household_id', household.id)
    if (updateError) { setError(updateError.message); return }
    setNotice(foodName + ' (' + retailerName(price.retailer_code) + '): ' + euro(Number(price.price_eur)) + ' für ' + formatAmount(quantity, price.package_unit) + ' → ' + euro(one.price) + ' für 1 ' + one.unit + '.')
    await refreshData()
  }

  // Grundausstattung (Salz, Öl, Gewürze …): Kennzeichen am Nahrungsmittel. Steht trotzdem auf der Einkaufsliste (Vorrat wird abgezogen).
  async function toggleStaple(food: FoodItem) {
    if (!supabase || !household) return
    const { error: updateError } = await supabase.from('household_foods').update({ is_staple: !food.is_staple }).eq('id', food.id).eq('household_id', household.id)
    if (updateError) { setError(updateError.message); return }
    setNotice(food.name + (food.is_staple ? ' ist keine Grundausstattung mehr.' : ' ist jetzt Grundausstattung.')); await refreshData()
  }
  const isStapleName = (name: string) => Boolean(foods.find(f => baseKey(f.name) === baseKey(name))?.is_staple)

  // Gruppe eines Nahrungsmittels von Hand ändern. Die Zutaten in Rezepten ziehen mit (Einkaufsliste nutzt ohnehin die aktuelle Gruppe).
  async function changeFoodCategory(food: FoodItem, category: string) {
    if (!supabase || !household || category === food.category) return
    const { error: updateError } = await supabase.from('household_foods').update({ category }).eq('id', food.id).eq('household_id', household.id)
    if (updateError) { setError(updateError.message); return }
    await supabase.from('recipe_ingredients').update({ aisle: category }).eq('food_item_id', food.id).eq('household_id', household.id)
    setNotice(food.name + ' steht jetzt unter „' + category + '“.'); await refreshData()
  }

  // 0.3.55 (Nick): übliche Packung je Nahrungsmittel – wird beim Bon vorgeschlagen, wenn dort keine Menge steht.
  const packInput = (quantityText: string, unitText: string): { quantity: number | null; unit: string | null } | string => {
    const raw = quantityText.trim().replace(',', '.'), unit = unitText.trim()
    if (!raw && !unit) return { quantity: null, unit: null }
    const quantity = Number(raw)
    if (!raw || !Number.isFinite(quantity) || quantity <= 0) return 'Bitte eine Packungsgröße größer als 0 eintragen, z. B. 250.'
    if (!unit) return 'Bitte die Einheit der Packung eintragen, z. B. g, ml oder Stk.'
    return { quantity, unit }
  }
  async function saveTypicalPack(food: FoodItem, quantityText: string, unitText: string) {
    if (!supabase || !household) return
    const pack = packInput(quantityText, unitText)
    if (typeof pack === 'string') { setError(pack); return }
    const { error: updateError } = await supabase.from('household_foods').update({ typical_package_quantity: pack.quantity, typical_package_unit: pack.unit }).eq('id', food.id).eq('household_id', household.id)
    if (updateError) { setError(updateError.message); return }
    setNotice(pack.quantity === null ? food.name + ': übliche Packung entfernt.' : food.name + ': übliche Packung ' + niceAmount(pack.quantity, pack.unit) + '.'); await refreshData()
  }

  // 0.3.53 (Nick): Menge reduzieren/ändern, MHD und Lagerort; Menge 0 → löschen (mit Sicherheitsabfrage)
  async function savePantryItem(item: PantryItem, changes: PantryChanges) {
    if (!supabase || !household) return
    if (changes.quantity !== null && changes.quantity <= 0) { await deletePantryItem(item); setEditingPantryId(null); return }
    setBusy(true); setError('')
    const { error: saveError } = await supabase.from('pantry_items').update({ quantity: changes.quantity, best_before: changes.best_before, storage_location: changes.storage_location, updated_at: new Date().toISOString() }).eq('id', item.id).eq('household_id', household.id)
    setBusy(false)
    if (saveError) { setError(saveError.message); return }
    setEditingPantryId(null); setNotice(item.name + ': ' + (changes.quantity === null ? 'Menge offen' : niceAmount(changes.quantity, item.unit)) + ' gespeichert.'); await refreshData()
  }

  async function deletePantryItem(item: PantryItem) {
    if (!supabase || !household || !window.confirm('Sicher, dass du das Element „' + item.name + '“ aus dem Vorrat löschen willst?')) return
    const { error: deleteError } = await supabase.from('pantry_items').delete().eq('id', item.id).eq('household_id', household.id)
    if (deleteError) setError(deleteError.message); else { setNotice(item.name + ' aus dem Vorrat gelöscht.'); await refreshData() }
  }

  function openDetails(recipeId: string, mealId: string | null) {
    setDetails({ recipeId, mealId })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function saveMealEdit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!supabase || !household || !editingMealId) return
    const form = new FormData(e.currentTarget)
    const recipeId = String(form.get('recipe_id') || '') || null
    const selectedRecipe = recipeId ? recipes.find(r => r.id === recipeId) : null
    const title = String(form.get('title') || '').trim() || selectedRecipe?.title || ''
    if (!title) { setError('Bitte gib dem Gericht einen Namen oder wähle ein Rezept.'); return }
    setBusy(true); setError('')
    const { error: updateError } = await supabase.from('meal_plan_entries').update({
      meal_date: String(form.get('meal_date')), meal_type: String(form.get('meal_type')),
      custom_title: title, recipe_id: recipeId, servings: Number(form.get('servings') || 2),
      ...(form.has('quantity') ? { quantity: String(form.get('quantity') || '').trim() ? Number(String(form.get('quantity')).replace(',', '.')) : null, unit: String(form.get('unit') || '').trim() || null } : {}),
    }).eq('id', editingMealId).eq('household_id', household.id)
    setBusy(false)
    if (updateError) { setError(updateError.message); return }
    setEditingMealId(null); setNotice('Gericht im Wochenplan aktualisiert.'); await refreshData()
  }

  async function deleteMeal(meal: Meal) {
    if (!supabase || !window.confirm(`Sicher, dass du das Element „${meal.custom_title || 'Dieses Gericht'}“ aus dem Wochenplan löschen willst?`)) return
    const { error: deleteError } = await supabase.from('meal_plan_entries').delete().eq('id', meal.id).eq('household_id', household!.id)
    if (deleteError) setError(deleteError.message); else { setEditingMealId(null); setNotice('Gericht aus dem Wochenplan entfernt.'); await refreshData() }
  }

  async function deleteRecipe(recipe: Recipe) {
    if (!supabase || !window.confirm(`Sicher, dass du das Element „Rezept: ${recipe.title}“ löschen willst? Bereits geplante Gerichte bleiben als freie Einträge im Wochenplan erhalten.`)) return
    const { error: deleteError } = await supabase.from('recipes').delete().eq('id', recipe.id).eq('household_id', household!.id)
    if (deleteError) setError(deleteError.message); else { setEditingRecipeId(null); setNotice('Rezept gelöscht. Geplante Gerichte bleiben im Wochenplan erhalten.'); await refreshData() }
  }

  // Histamin/Bewertung aus dem Bearbeiten-Formular (1–10, leer = kein Wert). Von Hand geänderter Histaminwert verliert die KI-Begründung.
  function scoreFields(form: FormData, recipe: Recipe) {
    // 0.3.57: Histamin mit einer Nachkommastelle (z. B. 6,5) – wie die Bewertung
    const histamineText = String(form.get('histamine_score') || '').replace(',', '.').trim()
    const histamineValue = Number(histamineText)
    const histamine = histamineText && histamineValue >= 1 && histamineValue <= 10 ? Math.round(histamineValue * 10) / 10 : null
    const ratingValue = Number(String(form.get('rating') || '').replace(',', '.').trim())
    const rating = String(form.get('rating') || '').trim() && ratingValue >= 1 && ratingValue <= 10 ? Math.round(ratingValue * 10) / 10 : null
    return { histamine_score: histamine, rating, ...(histamine !== (recipe.histamine_score == null ? null : Number(recipe.histamine_score)) ? { histamine_note: histamine === null ? null : 'Von Hand gesetzt', histamine_version: histamine === null ? null : HISTAMINE_VERSION } : {}) }
  }

  async function saveRecipeEdit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!supabase || !household || !editingRecipeId) return
    const recipe = recipes.find(r => r.id === editingRecipeId)
    if (!recipe) return
    const form = new FormData(e.currentTarget)
    const title = String(form.get('title') || '').trim()
    const foodIds = form.getAll('food_ids').map(String).filter(Boolean)
    if (!title || !foodIds.length) { setError('Bitte einen Namen und mindestens eine Zutat auswählen.'); return }
    setBusy(true); setError('')
    const { error: recipeError } = await supabase.from('recipes').update({ title, description: String(form.get('description') || '') || null, servings: Number(form.get('servings') || 2), prep_minutes: form.get('prep_minutes') ? Number(form.get('prep_minutes')) : null, cook_minutes: form.get('cook_minutes') ? Number(form.get('cook_minutes')) : null, category: String(form.get('category') || '') || null, ...scoreFields(form, recipe) }).eq('id', recipe.id).eq('household_id', household.id)
    if (recipeError) { setBusy(false); setError(recipeError.message); return }
    const oldIngredients = recipe.recipe_ingredients ?? []
    const rows = foods.filter(food => foodIds.includes(food.id)).map(food => {
      const existing = oldIngredients.find(item => item.food_item_id === food.id)
      const rawQuantity = String(form.get('quantity_' + food.id) || '').trim()
      const unit = String(form.get('unit_' + food.id) || food.default_unit || '').trim()
      return { ...(existing ? { id: existing.id } : {}), household_id: household.id, recipe_id: recipe.id, food_item_id: food.id, name: food.name, normalized_name: food.normalized_name, quantity: rawQuantity && Number.isFinite(Number(rawQuantity)) ? Number(rawQuantity) : null, unit: unit || null, aisle: food.category, is_optional: false, source_text: food.name }
    })
    // Bestehende Zutaten aktualisieren, neue einfügen. (Ein gemeinsamer upsert setzt bei neuen Zeilen id = null.)
    const existingRows = rows.filter(row => 'id' in row)
    const newRows = rows.filter(row => !('id' in row))
    const savedIngredients = existingRows.length ? await supabase.from('recipe_ingredients').upsert(existingRows) : { error: null }
    const addedIngredients = !savedIngredients.error && newRows.length ? await supabase.from('recipe_ingredients').insert(newRows) : { error: null }
    const ingredientError = savedIngredients.error ?? addedIngredients.error
    if (ingredientError) { setBusy(false); setError('Rezeptdaten gespeichert, Zutaten konnten aber nicht aktualisiert werden: ' + ingredientError.message); await refreshData(); return }
    const removedIds = oldIngredients.filter(item => !foodIds.includes(item.food_item_id || '')).map(item => item.id)
    if (removedIds.length) {
      const removed = await supabase.from('recipe_ingredients').delete().in('id', removedIds).eq('household_id', household.id)
      if (removed.error) { setBusy(false); setError('Rezept gespeichert, aber entfernte Zutaten konnten nicht bereinigt werden: ' + removed.error.message); await refreshData(); return }
    }
    // Foto: neues hochladen (verkleinert) und altes löschen, oder auf Wunsch entfernen.
    const photo = form.get('photo')
    const oldPhoto = recipe.photo_path ?? null
    if (photo instanceof File && photo.size > 0) {
      const path = household.id + '/' + recipe.id + '-' + crypto.randomUUID() + '.jpg'
      const uploaded = await supabase.storage.from('recipe-photos').upload(path, await shrinkImage(photo), { contentType: 'image/jpeg', upsert: false })
      if (uploaded.error) { setBusy(false); setError('Rezept gespeichert, Foto konnte nicht hochgeladen werden: ' + uploaded.error.message); await refreshData(); return }
      const linked = await supabase.from('recipes').update({ photo_path: path }).eq('id', recipe.id).eq('household_id', household.id)
      if (linked.error) { await supabase.storage.from('recipe-photos').remove([path]); setBusy(false); setError('Rezept gespeichert, Foto konnte nicht verknüpft werden: ' + linked.error.message); await refreshData(); return }
      if (oldPhoto) await supabase.storage.from('recipe-photos').remove([oldPhoto])
    } else if (form.get('remove_photo') && oldPhoto) {
      const unlinked = await supabase.from('recipes').update({ photo_path: null }).eq('id', recipe.id).eq('household_id', household.id)
      if (unlinked.error) { setBusy(false); setError('Foto konnte nicht entfernt werden: ' + unlinked.error.message); await refreshData(); return }
      await supabase.storage.from('recipe-photos').remove([oldPhoto])
    }
    setBusy(false); setEditingRecipeId(null); setNotice('Rezept und Zutaten wurden aktualisiert.'); await refreshData()
  }

  async function addFood(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!supabase || !household) return
    const formElement = e.currentTarget
    const form = new FormData(formElement)
    const split = splitOrganic(String(form.get('name') || '').trim())
    const name = split.base
    if (!name) return
    // Bio ist kein eigenes Nahrungsmittel: „Bio Eier“ → „Eier“. Bio wird beim Preis und im Vorrat vermerkt.
    const existing = foods.find(f => baseKey(f.name) === baseKey(name))
    if (existing) { formElement.reset(); setNotice('„' + existing.name + '“ gibt es schon im Katalog.' + (split.organic ? ' Bio ist ein Merkmal – beim Preis oder im Vorrat einfach „Bio“ anhaken.' : '')); return }
    const pack = packInput(String(form.get('pack_quantity') || ''), String(form.get('pack_unit') || ''))
    if (typeof pack === 'string') { setError(pack); return }
    const result = await supabase.from('household_foods').insert({ household_id: household.id, name, normalized_name: name.toLocaleLowerCase('de-DE'), category: String(form.get('category') || 'Sonstiges'), default_unit: String(form.get('default_unit') || '') || null, notes: String(form.get('notes') || '') || null, typical_package_quantity: pack.quantity, typical_package_unit: pack.unit, source_name: 'Manuell', created_by: session?.user.id })
    if (result.error) { setError(result.error.message); return }
    formElement.reset(); setNotice(name + ' wurde hinzugefügt.' + (split.organic ? ' Bio ist ein Merkmal – beim Preis oder im Vorrat „Bio“ anhaken.' : '')); await refreshData()
  }

  async function addRecipe(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const currentUser = session?.user
    if (!supabase || !household || !currentUser) return
    const formElement = e.currentTarget
    const form = new FormData(formElement)
    const title = String(form.get('title') || '').trim()
    const foodIds = form.getAll('food_ids').map(String).filter(Boolean)
    if (!title) return
    if (!foodIds.length) { setError('Bitte mindestens ein Nahrungsmittel aus dem Katalog auswählen.'); return }
    setBusy(true); setError('')
    const created = await supabase.from('recipes').insert({ household_id: household.id, title, description: String(form.get('description') || '') || null, source_type: 'manual', servings: Number(form.get('servings') || 2), prep_minutes: form.get('prep_minutes') ? Number(form.get('prep_minutes')) : null, cook_minutes: form.get('cook_minutes') ? Number(form.get('cook_minutes')) : null, instructions: [], notes: null, category: String(form.get('category') || '') || null, created_by: currentUser.id }).select('id').single()
    if (created.error) { setBusy(false); setError(created.error.message); return }
    const rows = foods.filter(food => foodIds.includes(food.id)).map(food => { const rawQuantity = String(form.get('quantity_' + food.id) || '').trim(); const unit = String(form.get('unit_' + food.id) || food.default_unit || '').trim(); return { household_id: household.id, recipe_id: created.data.id, food_item_id: food.id, name: food.name, normalized_name: food.normalized_name, quantity: rawQuantity && Number.isFinite(Number(rawQuantity)) ? Number(rawQuantity) : null, unit: unit || null, aisle: food.category, is_optional: false, source_text: food.name } })
    const inserted = await supabase.from('recipe_ingredients').insert(rows)
    if (inserted.error) { setBusy(false); setError('Rezept gespeichert, Zutaten konnten nicht gespeichert werden: ' + inserted.error.message); await refreshData(); return }
    setBusy(false); formElement.reset(); setNewRecipePicker(k => k + 1); await refreshData()
    // Neues Rezept: Anleitung und fehlende Mengen automatisch von der KI ergänzen lassen.
    await completeRecipes([{ id: created.data.id, title, description: null, servings: Number(form.get('servings') || 2), prep_minutes: null, cook_minutes: null, notes: null, instructions: [], recipe_ingredients: [] }])
  }

  async function saveSettings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!supabase || !household) return
    const form = new FormData(e.currentTarget)
    const next = {
      household_id: household.id, weekly_budget: Number(form.get('weekly_budget') || 100),
      histamine_low_enabled: form.get('histamine_low_enabled') === 'on',
      tomato_free_enabled: form.get('tomato_free_enabled') === 'on',
      cream_free_enabled: form.get('cream_free_enabled') === 'on',
      vegetable_rich_enabled: form.get('vegetable_rich_enabled') === 'on',
      dietary_notes: String(form.get('dietary_notes') || '') || null,
      prefer_organic: form.get('prefer_organic') === 'on',
    }
    const { error: saveError } = await supabase.from('household_settings').upsert(next, { onConflict: 'household_id' })
    if (saveError) setError(saveError.message); else { setSettings(next); setNotice('Einstellungen gespeichert.') }
  }

  const days = weekDates(weekStart)
  // 0.3.53 (Nick): Was läuft in der angezeigten Woche ab – und ist es schon eingeplant?
  const expiryNotices = weekExpiries(pantry, meals, id => recipes.find(r => r.id === id)?.recipe_ingredients ?? [], localISO(days[6]), todayISO())
  const dayLabel = (iso: string) => new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }).format(new Date(iso + 'T12:00:00'))
  // Schlüssel eines Einkaufsartikels (Name ohne Bio + Einheit); gleicher Schlüssel wie bisher für Namen ohne „Bio“.
  const shoppingKey = (name: string, unit: string | null) => splitOrganic(name).base.toLocaleLowerCase('de-DE').trim() + '|' + (unit || '').toLocaleLowerCase('de-DE').trim()
  type DemandLine = { mealId: string; mealTitle: string; recipeTitle: string; name: string; quantity: number | null; unit: string | null; aisle: string; normalized: string; kind: 'recipe' | 'food'; recipeId: string | null; ingredientId: string | null; recipeServings: number }
  const recipeDemand = meals.flatMap((meal): DemandLine[] => {
    if (meal.food_item_id) {
      const food = foods.find(f => f.id === meal.food_item_id)
      const name = food?.name || meal.custom_title || ''
      return [{ mealId: meal.id, mealTitle: name, recipeTitle: 'Einzeln', name, quantity: meal.quantity === null ? null : Number(meal.quantity), unit: meal.unit, aisle: food?.category || 'Sonstiges', normalized: name.toLocaleLowerCase('de-DE').trim(), kind: 'food', recipeId: null, ingredientId: null, recipeServings: 1 }]
    }
    if (!meal.recipe_id) return []
    const recipe = recipes.find(r => r.id === meal.recipe_id)
    if (!recipe) return []
    return (recipe.recipe_ingredients ?? []).filter(ingredient => !ingredient.is_optional).map(ingredient => ({
      mealId: meal.id, mealTitle: recipe.title, recipeTitle: recipe.title, name: ingredient.name,
      quantity: ingredient.quantity === null ? null : Number(ingredient.quantity) * Number(meal.servings || recipe.servings) / Math.max(1, Number(recipe.servings || 1)),
      // Gruppe immer aktuell aus dem Nahrungsmittel-Katalog (Gruppenwechsel wirkt sofort), sonst die beim Anlegen kopierte.
      unit: ingredient.unit, aisle: foods.find(f => f.id === ingredient.food_item_id)?.category || ingredient.aisle || 'Sonstiges', normalized: (ingredient.name || '').toLocaleLowerCase('de-DE').trim(),
      kind: 'recipe', recipeId: recipe.id, ingredientId: ingredient.id, recipeServings: Number(recipe.servings || 1),
    }))
  })
  // Gesamteinkauf: Bedarf aus dem Wochenplan + manuelle Artikel, gleiche Artikel addiert, Vorrat (umgerechnet) abgezogen.
  type PlanLine = { kind: 'recipe' | 'food'; mealId: string; recipeId: string | null; recipeTitle: string; ingredientId: string | null; quantityMissing: boolean; recipeServings: number }
  const shoppingTotals = (() => {
    const groups = new Map<string, { key: string; name: string; unit: string | null; aisle: string; needed: number | null; pantry: number; manualRows: ShoppingItem[]; planLines: PlanLine[] }>()
    const groupFor = (rawName: string, unit: string | null, aisle: string) => {
      const name = splitOrganic(rawName).base
      const key = shoppingKey(rawName, unit)
      const current = groups.get(key) ?? { key, name, unit, aisle, needed: 0, pantry: 0, manualRows: [], planLines: [] }
      groups.set(key, current)
      return current
    }
    recipeDemand.forEach(line => {
      const group = groupFor(line.name, line.unit, line.aisle)
      group.needed = group.needed === null || line.quantity === null ? null : group.needed + line.quantity
      group.planLines.push({ kind: line.kind, mealId: line.mealId, recipeId: line.recipeId, recipeTitle: line.recipeTitle, ingredientId: line.ingredientId, quantityMissing: line.quantity === null, recipeServings: line.recipeServings })
    })
    shopping.forEach(item => {
      const group = groupFor(item.name, item.unit, item.aisle || 'Sonstiges')
      group.needed = group.needed === null || item.quantity === null ? null : group.needed + Number(item.quantity)
      group.manualRows.push(item)
    })
    for (const group of groups.values()) {
      // Bio und normal zählen gleich: „Bio Eier“ im Vorrat decken „Eier“ auf der Liste.
      const key = baseKey(group.name)
      group.pantry = pantry.filter(p => baseKey(p.name || '') === key && p.quantity !== null && sameKind(p.unit, group.unit))
        .reduce((sum, p) => sum + fromBase(toBase(Number(p.quantity), p.unit).quantity, group.unit), 0)
    }
    return Array.from(groups.values()).map(group => {
      const check = planChecks.find(c => c.item_key === group.key)
      const fromPlan = group.planLines.length > 0
      const checked = (fromPlan || group.manualRows.length > 0) && (!fromPlan || Boolean(check?.checked)) && group.manualRows.every(row => row.checked)
      const hidden = fromPlan && Boolean(check?.hidden) && group.manualRows.length === 0
      return { ...group, fromPlan, checked, hidden, pantry: Math.round(group.pantry * 1000) / 1000, toBuy: group.needed === null ? null : Math.max(0, Math.round((group.needed - group.pantry) * 1000) / 1000) }
    })
      .filter(group => group.needed === null || (group.toBuy ?? 0) > 0 || group.manualRows.length > 0)
      .sort((a,b) => compareAisles(a.aisle, b.aisle) || a.name.localeCompare(b.name, 'de-DE'))
  })()
  type ShoppingGroup = typeof shoppingTotals[number]
  const visibleShopping = shoppingTotals.filter(group => !group.hidden)
  const openCount = visibleShopping.filter(group => !group.checked).length
  const doneCount = visibleShopping.filter(group => group.checked).length
  const hiddenCount = shoppingTotals.filter(group => group.hidden).length
  // Gelöschte (ausgeblendete) Artikel verschwinden in allen Ansichten der Einkaufsliste.
  const hiddenKeys = new Set(shoppingTotals.filter(group => group.hidden).map(group => group.key))
  const showHiddenButton = hiddenCount > 0 && <button type="button" className="text-link" onClick={showHiddenShopping}>{hiddenCount} ausgeblendete wieder anzeigen</button>
  const amountText = (group: ShoppingGroup) => group.toBuy === null ? 'Menge offen' : niceAmount(group.toBuy, group.unit, { shop: true })

  // Geschätzter Einkaufswert je geplantem Eintrag und Budget der Woche.
  const mealCosts = new Map<string, { cost: number | null; missing: CostLine[] }>()
  for (const meal of meals) {
    if (meal.food_item_id) {
      const line = estimateCost({ name: meal.custom_title || '', food_item_id: meal.food_item_id, quantity: meal.quantity === null ? null : Number(meal.quantity), unit: meal.unit }, foods, foodPrices, priceOptions)
      mealCosts.set(meal.id, { cost: line.cost, missing: line.basis === 'missing' ? [line] : [] })
    } else if (meal.recipe_id) {
      const recipe = recipes.find(r => r.id === meal.recipe_id)
      if (recipe) { const cost = estimateRecipeCost(recipe, meal.servings, foods, foodPrices, priceOptions); mealCosts.set(meal.id, { cost: cost.total, missing: cost.missing }) }
    }
  }
  const plannedTotal = Math.round([...mealCosts.values()].reduce((sum, c) => sum + (c.cost ?? 0), 0) * 100) / 100
  const budgetMissing = [...new Map([...mealCosts.values()].flatMap(c => c.missing).map(line => [line.foodId ?? line.name, line])).values()]
  const freeMeals = meals.filter(m => !m.recipe_id && !m.food_item_id).length
  const weekEntries = meals.filter(m => m.meal_type === 'week')
  const costLabel = (id: string) => { const c = mealCosts.get(id); return !c ? '' : c.cost === null ? 'Preis fehlt' : '≈ ' + euro(c.cost) + (c.missing.length ? ' · ' + c.missing.length + ' Preis fehlt' : '') }
  // Einkaufswert je Rezept (für Anzeige und Sortierung nach Preis pro Portion).
  const recipeCosts = new Map(recipes.map(r => [r.id, estimateRecipeCost(r, r.servings, foods, foodPrices, priceOptions)]))
  // 0.3.57: Gesundheitswert je Rezept – fest berechnet aus den Nährwerten (BLS 4.0) der Nahrungsmittel, ohne KI.
  const foodById = new Map(foods.map(f => [f.id, f]))
  const healthInput = (ingredients: RecipeIngredient[]) => ingredients.map(i => ({ name: i.name, quantity: i.quantity === null ? null : Number(i.quantity), unit: i.unit, is_optional: i.is_optional, food: i.food_item_id ? foodById.get(i.food_item_id) ?? null : null }))
  const healthOf = new Map<string, HealthResult>(recipes.map(r => [r.id, recipeHealth(healthInput(r.recipe_ingredients ?? []), Number(r.servings || 1))]))
  // Wochencheck (DGE 2024) je Person aus Rezepten und einzelnen Nahrungsmitteln der Woche – Haushalt mit 2 Personen.
  const weekCheck = weekHealth(meals.flatMap(m => {
    if (m.recipe_id) { const h = healthOf.get(m.recipe_id); return h ? [{ health: h, portions: Number(m.servings || 1) }] : [] }
    const food = m.food_item_id ? foodById.get(m.food_item_id) : undefined
    if (!food) return []
    const single = recipeHealth([{ name: food.name, quantity: m.quantity === null ? null : Number(m.quantity), unit: m.unit, food }], 1)
    return [{ health: { ...single, score: null }, portions: 1 }]
  }), 2)
  const costPerPortion = (r: Recipe) => { const c = recipeCosts.get(r.id); return !c || (c.total === 0 && c.missing.length > 0) ? null : c.total / Math.max(1, Number(r.servings || 1)) }
  // 0.3.52: eigenes Foto vor verlinktem Cookidoo-Bild ('' = auf Cookidoo kein Bild gefunden)
  const recipeImage = (r: Recipe): string | undefined => (r.photo_path ? photoUrls[r.photo_path] : undefined) || r.image_url || undefined
  const recipeCostText = (r: Recipe) => { const c = recipeCosts.get(r.id); const portion = costPerPortion(r); return !c ? '' : '≈ ' + euro(c.total) + (portion !== null && r.servings > 1 ? ' (≈ ' + euro(portion) + '/Portion)' : '') + (c.missing.length ? ' (Preise unvollständig)' : '') }
  const recipeSortValue = (r: Recipe, sort: RecipeSort) => sort.startsWith('health') ? (healthOf.get(r.id)?.score ?? null) : sort.startsWith('histamine') ? (r.histamine_score == null ? null : Number(r.histamine_score)) : sort.startsWith('rating') ? (r.rating == null ? null : Number(r.rating)) : sort.startsWith('cost') ? costPerPortion(r) : recipeMinutes(r)
  // Sortieren (nichts ausblenden). Rezepte ohne Wert stehen immer am Ende.
  const compareRecipes = (sort: RecipeSort) => (a: Recipe, b: Recipe) => {
    const va = recipeSortValue(a, sort), vb = recipeSortValue(b, sort)
    if (va === null || vb === null) return va === null && vb === null ? a.title.localeCompare(b.title, 'de-DE') : va === null ? 1 : -1
    return (sort.endsWith('desc') ? vb - va : va - vb) || a.title.localeCompare(b.title, 'de-DE')
  }
  const sortRecipes = (list: Recipe[], sort: RecipeSort) => sort === 'standard' ? list : [...list].sort(compareRecipes(sort))
  const inGroup = (r: Recipe, group: string) => !group || (group === '-' ? !r.category : r.category === group)
  const groupCount = (group: string) => recipes.filter(r => inGroup(r, group)).length
  const ungrouped = recipes.filter(r => !r.category).length
  // Rezeptliste (seit 0.3.58 mit Suche) und Rezept-Auswahl im Wochenplan: gleiche Suche in Name, Liste, Gruppe und Zutaten.
  const searchedRecipes = recipes.filter(r => recipeMatches(r, recipeSearch))
  const filteredRecipes = sortRecipes(searchedRecipes.filter(r => inGroup(r, recipeGroupFilter)), recipeSort)
  const recipeSearchCounts = { all: searchedRecipes.length, of: (group: string) => searchedRecipes.filter(r => inGroup(r, group)).length, none: searchedRecipes.filter(r => !r.category).length }
  const pickerRecipes = sortRecipes(recipes.filter(r => inGroup(r, pickerGroup) && recipeMatches(r, pickerSearch)), pickerSort)
  // counts: eigene Zählung (z. B. „Was kochen?“ zählt nur Rezepte, für die alles da ist)
  const groupChips = (value: string, onChange: (group: string) => void, counts?: { all: number; of: (group: string) => number; none: number }) => {
    const all = counts?.all ?? recipes.length, of = counts?.of ?? groupCount, none = counts?.none ?? ungrouped
    const chips: [string, string, number][] = [['', 'Alle', all], ...recipeGroups.map((group): [string, string, number] => [group, group, of(group)]).filter(([group, , count]) => count > 0 || group === value), ...(none > 0 || value === '-' ? [['-', 'Ohne Gruppe', none] as [string, string, number]] : [])]
    return <div className="group-chips" role="group" aria-label="Nach Gruppe filtern">{chips.map(([group, label, count]) => <button type="button" key={group || 'alle'} className={'group-chip' + (value === group ? ' active' : '')} aria-pressed={value === group} onClick={() => onChange(group)}>{label}<small>{count}</small></button>)}</div>
  }
  const selectedMealRecipe = mealRecipeId ? recipes.find(r => r.id === mealRecipeId) ?? null : null
  const weekEntriesCost = weekEntries.reduce((sum, m) => sum + (mealCosts.get(m.id)?.cost ?? 0), 0)
  const weekEntriesMissing = weekEntries.some(m => mealCosts.get(m.id)?.cost == null)
  // Einkaufsliste: prognostizierter Preis für die noch zu kaufende Menge (Vorrat schon abgezogen).
  const shoppingCost = (item: { name: string; unit: string | null; toBuy: number | null }) => item.toBuy === 0 ? null : estimateCost({ name: item.name, food_item_id: null, quantity: item.toBuy, unit: item.unit }, foods, foodPrices, priceOptions)
  const shoppingCostLines = visibleShopping.map(shoppingCost).filter((line): line is CostLine => line !== null)
  const shoppingTotal = Math.round(shoppingCostLines.reduce((sum, line) => sum + (line.cost ?? 0), 0) * 100) / 100
  const shoppingMissing = shoppingCostLines.filter(line => line.basis === 'missing').length
  const shoppingCostText = (line: CostLine | null) => !line ? '' : line.cost === null ? 'Preis fehlt' : '≈ ' + euro(line.cost) + (line.organic ? ' · Bio' : '')

  return <div className={"app-shell theme-" + visualTheme + (deviceMode === "tablet" ? " device-tablet" : deviceMode === "phone" ? " device-phone" : "")}>
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">B.</div><div><strong>BLANKMANN</strong><span>FOODPLANNER</span></div></div>
      <div className="household-chip"><span className="online-dot" />{household.name}<ChevronDown size={14} /></div>
      <nav>{nav.map(item => <button key={item.id} className={'nav-item' + (tab === item.id ? ' active' : '') + (phoneNav.includes(item.id) ? '' : ' nav-secondary')} onClick={() => goTo(item.id)}><item.icon size={18} strokeWidth={1.8} /><span className="nav-label">{item.label}</span>{item.short && <span className="nav-short">{item.short}</span>}{item.id === 'shopping' && openCount > 0 && <small>{openCount}</small>}</button>)}<button type="button" className={'nav-item nav-more' + (moreOpen || !phoneNav.includes(tab) ? ' active' : '')} aria-expanded={moreOpen} aria-haspopup="dialog" onClick={() => setMoreOpen(open => !open)}><MoreDots /><span className="nav-label">Mehr</span></button></nav>
      <div className="sidebar-bottom"><div className="budget-mini"><div className="budget-mini-top"><span>Wochenbudget</span><strong>{euro(budget)}</strong></div><div className="progress"><i style={{ width: Math.min(100, plannedTotal / Math.max(1, budget) * 100) + '%' }} /></div><small>≈ {euro(plannedTotal)} verplant · {budget-plannedTotal>=0?'≈ '+euro(budget-plannedTotal)+' frei':'≈ '+euro(plannedTotal-budget)+' drüber'}</small></div><button className="profile-button" onClick={signOut}><div className="avatar">{(session.user.email?.[0] ?? 'B').toUpperCase()}</div><span><b>Mein Konto</b><small>Abmelden</small></span><LogOut size={16} /></button></div>
    </aside>
    {moreOpen && <div className="more-backdrop" onClick={() => setMoreOpen(false)}><div className="more-sheet" role="dialog" aria-label="Mehr" onClick={e => e.stopPropagation()}>{[...nav.filter(item => !phoneNav.includes(item.id)), { id: 'settings' as Tab, label: 'Einstellungen', icon: Settings2 }].map(item => <button type="button" key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => goTo(item.id)}><item.icon size={19} strokeWidth={1.8} /><span>{item.label}</span></button>)}</div></div>}
    <main className="main-content">
      <header className="topbar"><div className="topbar-left"><div className="breadcrumb">Dein Zuhause <span>/</span> {nav.find(n => n.id === tab)?.label}</div></div><div className="mobile-brand"><div className="brand-mark">B.</div><div className="mobile-brand-copy"><strong>BLANKMANN</strong></div></div><div className="topbar-right"><span className="sync-status"><i /> Gemeinsam synchronisiert</span><button className="icon-button" aria-label="Einstellungen" onClick={() => setTab('settings')}><Settings2 size={19} /></button></div></header>
      <div className="page-wrap">
        {error && <div className="alert error"><span>{error}</span><button onClick={() => setError('')}><X size={16}/></button></div>}
        {notice && <div className="alert success"><Check size={16}/>{notice}</div>}
        {details && (() => {
          const recipe = recipes.find(r => r.id === details.recipeId)
          const meal = details.mealId ? meals.find(m => m.id === details.mealId) ?? null : null
          return recipe ? <RecipeDetails key={recipe.id + (meal?.id ?? '')} photoUrl={recipeImage(recipe) ?? null} recipe={recipe} health={healthOf.get(recipe.id) ?? null} meal={meal ? { id: meal.id, servings: meal.servings, cooked_at: meal.cooked_at, meal_date: meal.meal_date } : null} foods={foods} prices={foodPrices} preferOrganic={priceOptions.preferOrganic} pantry={pantry} householdId={household.id} accessToken={session.access_token} onChanged={refreshData} onClose={() => setDetails(null)} onNotice={setNotice} onError={setError} /> : null
        })()}
        {tab === 'overview' && <section>
          <div className="page-heading"><div><div className="eyebrow">{new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()).toUpperCase()} · {new Date().getDay() === 1 ? 'DEIN WOCHENSTART' : 'DEINE WOCHE'}</div><h1>Was gibt’s diese Woche?</h1></div></div>
          <div className="stat-grid">
            <Stat label="Noch frei" value={euro(Math.abs(budget-plannedTotal))} sub={budget-plannedTotal>=0?'von '+euro(budget)+' Budget':'über Budget'} warn={budget-plannedTotal<0} onClick={()=>setTab('planner')} />
            <Stat label="Einzukaufen" value={String(openCount)} onClick={()=>setTab('shopping')} />
            <Stat label="Im Vorrat" value={String(pantry.length)} onClick={()=>setTab('pantry')} />
            <Stat label="Mahlzeiten" value={String(meals.filter(m => !m.food_item_id && m.meal_type !== 'week').length)} onClick={()=>setTab('planner')} />
          </div>
          <div className="content-grid">
            <div className="panel week-panel"><div className="panel-head"><div><span className="eyebrow">DEIN SPEISEPLAN</span><h2>Diese Woche</h2></div><button className="text-link" onClick={() => setTab('planner')}>Plan öffnen <span>→</span></button></div>
              <div className="week-strip">{days.map(d => <button key={d.toISOString()} onClick={() => setTab('planner')} className={localISO(d) === todayISO() ? 'day-pill today' : 'day-pill'}><b>{shortDate(d).split(',')[0]}</b><span>{d.getDate()}</span></button>)}</div>
              {meals.length ? <div className="meal-preview">{meals.filter(m => m.meal_type !== 'week').slice(0,4).map(m => <div className="meal-row" key={m.id}><span className="meal-dot"/><div><b>{m.custom_title || 'Mahlzeit'}</b><small>{new Date(m.meal_date+'T12:00:00').toLocaleDateString('de-DE',{weekday:'long'})} · {mealLabel(m.meal_type)}</small></div></div>)}</div> : <div className="empty-state compact"><div className="empty-illustration"><CookingPot size={24}/></div><b>Der Plan ist noch leer.</b><span>Füge eure ersten Gerichte hinzu.</span><button className="button button-dark button-small" onClick={() => setTab('planner')}>Woche planen <span>→</span></button></div>}{weekEntries.length>0&&<div className="week-overview-items"><span className="eyebrow">FÜR DIE GANZE WOCHE</span>{weekEntries.map(m=><div className="cost-line" key={m.id}><div><b>{m.custom_title}</b><small>{formatAmount(m.quantity===null?null:Number(m.quantity),m.unit)}{costLabel(m.id)?' · '+costLabel(m.id):''}</small></div><span className="meal-actions"><button type="button" onClick={()=>deleteMeal(m)} aria-label={(m.custom_title||'Eintrag')+' löschen'}><Trash2 size={13}/></button></span></div>)}</div>}
            </div>
            <div className="panel list-panel"><div className="panel-head"><div><span className="eyebrow">GUT VORBEREITET</span><h2>Einkauf im Blick</h2></div></div>
              {shopping.length ? <><div className="shopping-progress"><div className="progress"><i style={{width:(shopping.filter(i=>i.checked).length/ shopping.length*100)+'%'}}/></div><small>{shopping.filter(i=>i.checked).length} von {shopping.length} erledigt</small></div>{shopping.filter(i=>!i.checked).slice(0,5).map(i=><div className="mini-item" key={i.id}><button className="check-circle" onClick={()=>toggleShopping(i)} aria-label="Abhaken"/><span>{i.name}</span>{i.quantity && <small>{niceAmount(i.quantity, i.unit, { shop: true })}</small>}</div>)}<button className="button button-light button-full" onClick={()=>setTab('shopping')}>Zur Einkaufsliste</button></> : <div className="empty-state compact"><div className="empty-illustration"><ShoppingBasket size={24}/></div><b>Alles auf Anfang.</b><span>Deine Einkaufsliste wartet auf dich.</span><button className="button button-dark button-small" onClick={()=>setTab('shopping')}>Artikel hinzufügen</button></div>}
            </div>
          </div>
          
        </section>}
        {tab === 'planner' && <section><div className="page-heading"><div><h1>Wochenplan</h1></div></div><div className="week-controls"><button className="button button-light" onClick={()=>setWeekStart(mondayISO(new Date(new Date(weekStart+'T12:00:00').getTime()-7*86400000)))}>← Vorherige Woche</button><b>{new Intl.DateTimeFormat('de-DE',{day:'2-digit',month:'long'}).format(new Date(weekStart+'T12:00:00'))} – {new Intl.DateTimeFormat('de-DE',{day:'2-digit',month:'long',year:'numeric'}).format(days[6])}</b><button className="button button-light" onClick={()=>setWeekStart(mondayISO(new Date(new Date(weekStart+'T12:00:00').getTime()+7*86400000)))}>Nächste Woche →</button></div>
          
          <div className="plan-quick" role="group" aria-label="Woche verwalten"><button type="button" className={'quick-chip'+(planCollapsed.budget?'':' active')+(budget-plannedTotal<0?' warn':'')} aria-expanded={!planCollapsed.budget} onClick={()=>togglePlanPanel('budget')}><CircleDollarSign size={15}/><span>{budget-plannedTotal>=0?'≈ '+euro(budget-plannedTotal)+' frei':'≈ '+euro(plannedTotal-budget)+' drüber'}</span></button><button type="button" className={'quick-chip'+(planCollapsed.week?'':' active')} aria-expanded={!planCollapsed.week} onClick={()=>togglePlanPanel('week')}><Apple size={15}/><span>Für die Woche{weekEntries.length?' · '+weekEntries.length:''}</span></button><button type="button" className={'quick-chip'+(planCollapsed.health?'':' active')} aria-expanded={!planCollapsed.health} onClick={()=>togglePlanPanel('health')} title="Gesundheit dieser Woche (DGE)"><Heart size={15}/><span>{weekCheck.avg!==null?'Ø '+formatScore(weekCheck.avg):'Gesundheit'}</span></button><button type="button" className={'quick-chip'+(planCollapsed.mealAdd?'':' active')} aria-expanded={!planCollapsed.mealAdd} onClick={()=>togglePlanPanel('mealAdd')}><Plus size={15}/><span>Mahlzeit</span></button></div>
          {!planCollapsed.budget&&<div className="panel week-budget"><div className="panel-head panel-toggle" {...planToggleProps('budget')}><div><span className="eyebrow">BUDGET DIESER WOCHE</span>{planCollapsed.budget?<h2>{euro(budget)} Budget · {budget-plannedTotal>=0?<>≈ {euro(budget-plannedTotal)} noch frei</>:<span className="over">≈ {euro(plannedTotal-budget)} über Budget</span>}</h2>:<><h2>{euro(budget)} Budget · ≈ {euro(plannedTotal)} verplant</h2><small className="muted">Geschätzter Einkaufswert der geplanten Gerichte und Nahrungsmittel – aus euren Bon-, Referenz- und selbst eingetragenen Preisen.</small></>}</div><span className="panel-toggle-icons"><CircleDollarSign size={20}/><span className="panel-chevron"><ChevronDown size={18}/></span></span></div>
            {!planCollapsed.budget&&<><div className="week-budget-figures"><div><small>Budget</small><b>{euro(budget)}</b></div><div><small>Verplant ≈</small><b>{euro(plannedTotal)}</b></div><div><small>{budget-plannedTotal>=0?'Noch frei ≈':'Über Budget ≈'}</small><b className={budget-plannedTotal<0?'over':''}>{euro(Math.abs(budget-plannedTotal))}</b></div></div>
            <div className="progress"><i style={{width:Math.min(100,plannedTotal/Math.max(1,budget)*100)+'%'}}/></div>
            {budgetMissing.length>0&&<div style={{marginTop:12}}><small className="muted">Ohne Preis – noch nicht eingerechnet:</small>{budgetMissing.map(line=><div className="cost-line" key={line.foodId??line.name}><div><b>{line.name}</b><ManualPriceForm foods={foods} householdId={household.id} foodId={line.foodId} foodName={line.name} defaultQuantity={line.quantity} defaultUnit={line.unit} defaultOrganic={priceOptions.preferOrganic} onSaved={refreshData} onError={setError}/></div><strong>Preis fehlt</strong></div>)}</div>}
            {freeMeals>0&&<small className="muted" style={{display:'block',marginTop:8}}>{freeMeals} freie(s) Gericht(e) ohne Rezept – dafür lässt sich kein Preis schätzen.</small>}</>}
          </div>}
          {!planCollapsed.week&&<div className="panel week-items"><div className="panel-head panel-toggle" {...planToggleProps('week')}><div><span className="eyebrow">FÜR DIE GANZE WOCHE</span><h2>Einzelne Nahrungsmittel</h2><small className="muted">{planCollapsed.week?(weekEntries.length?weekEntries.length+' Nahrungsmittel · ≈ '+euro(weekEntriesCost)+(weekEntriesMissing?' · Preis fehlt teilweise':''):'Noch nichts für die ganze Woche eingeplant.'):'Z. B. Obst, Snacks oder Getränke ohne festen Tag. Sie kommen auf die Einkaufsliste und zählen zum Budget.'}</small></div><span className="panel-toggle-icons"><Apple size={20}/><span className="panel-chevron"><ChevronDown size={18}/></span></span></div>
            {!planCollapsed.week&&<>{weekEntries.length?weekEntries.map(m=><div className="cost-line" key={m.id}><div><b>{m.custom_title}</b><small>{formatAmount(m.quantity===null?null:Number(m.quantity),m.unit)}</small></div><span style={{display:'flex',gap:10,alignItems:'center'}}><strong>{costLabel(m.id)}</strong><span className="meal-actions"><button type="button" onClick={()=>deleteMeal(m)} aria-label={(m.custom_title||'Eintrag')+' löschen'}><Trash2 size={13}/></button></span></span></div>):<p className="muted">Noch nichts für die ganze Woche eingeplant.</p>}
            <QuickPick groups={weekGroups(foods)} title="Schnellauswahl" hint="Gruppe antippen, dann auswählen – Menge ist die übliche Packung." busy={busy} submitLabel={n=>n+' für die Woche eintragen'} onSubmit={items=>addFoodEntries(items,weekStart,'week')}/>
            <form className="food-add-form" onSubmit={e=>addFoodEntry(e,weekStart,'week')} style={{marginTop:12}}><label>Nahrungsmittel<FoodPicker foods={foods} name="food" placeholder="z. B. Bananen" ariaLabel="Nahrungsmittel für die ganze Woche"/></label><label>Menge<input name="quantity" inputMode="decimal" placeholder="1" style={{width:80}}/></label><label>Einheit<input name="unit" placeholder="kg" style={{width:80}}/></label><button className="button button-dark" disabled={busy}><Plus size={16}/> Für die Woche</button></form></>}
          </div>}
          {!planCollapsed.health&&(()=>{const fish=weekCheck.fishMeals;const fishText=(Number.isInteger(fish)?String(fish):fish.toFixed(1).replace('.',','))+'×';const goals=[
            {name:'Fleisch & Wurst',goal:'höchstens '+WEEK_GOALS.meatMax+' g pro Woche',value:Math.round(weekCheck.meat)+' g',ok:weekCheck.meat<=WEEK_GOALS.meatMax},
            {name:'Fisch',goal:WEEK_GOALS.fishMin+'–'+WEEK_GOALS.fishMax+'× pro Woche',value:fishText,ok:fish>=WEEK_GOALS.fishMin},
            {name:'Hülsenfrüchte',goal:'mindestens '+WEEK_GOALS.legumesMin+' g (gegart) pro Woche',value:Math.round(weekCheck.legumes)+' g',ok:weekCheck.legumes>=WEEK_GOALS.legumesMin},
          ];return <div className="panel week-health"><div className="panel-head panel-toggle" {...planToggleProps('health')}><div><span className="eyebrow">GESUNDHEIT DIESER WOCHE</span><h2>{weekCheck.avg!==null?<>Ø {formatScore(weekCheck.avg)}/10 Gesundheitswert</>:'Noch keine Rezepte mit Gesundheitswert'}</h2><small className="muted">{weekCheck.scored?weekCheck.scored+' Rezept'+(weekCheck.scored===1?'':'e')+' mit Wert · ':''}je Person (2 Personen) aus den geplanten Gerichten und Nahrungsmitteln, Richtwerte der DGE 2024</small></div><span className="panel-toggle-icons"><Heart size={20}/><span className="panel-chevron"><ChevronDown size={18}/></span></span></div>
            <div className="health-goals">{goals.map(g=><div className={'health-goal'+(g.ok?' ok':' open')} key={g.name}><span className="health-goal-mark" aria-hidden="true">{g.ok?'✓':'!'}</span><div><b>{g.name}</b><small>{g.goal}</small></div><strong>{g.value}</strong></div>)}</div>
          </div>})()}
          {!planCollapsed.mealAdd&&<form id="meal-form" key={'meal-form-'+mealDefaults.n} className="panel form-panel meal-add" onSubmit={addMeal}>{addPanelHead('mealAdd','Mahlzeit eintragen')}<div className="add-panel-body"><div className="form-row"><label>Gericht (frei oder Rezept)<input name="title" placeholder={selectedMealRecipe?selectedMealRecipe.title:'Freies Gericht – oder Rezept auswählen'}/></label><div className="meal-recipe-choice"><span className="meal-recipe-label">Rezept</span><input type="hidden" name="recipe_id" value={mealRecipeId??''}/>{selectedMealRecipe?<div className="meal-recipe-selected"><b>{selectedMealRecipe.title}</b><button type="button" className="text-link" onClick={()=>setRecipePickerOpen(open=>!open)} aria-expanded={recipePickerOpen}>{recipePickerOpen?'Übersicht schließen':'Ändern'}</button><button type="button" className="text-link" onClick={()=>setMealRecipeId(null)}>Entfernen</button></div>:<button type="button" className="button button-light" onClick={()=>setRecipePickerOpen(open=>!open)} aria-expanded={recipePickerOpen}><BookOpen size={15}/> {recipePickerOpen?'Übersicht schließen':'Aus euren Rezepten wählen'}</button>}</div><label>Tag<input name="meal_date" type="date" defaultValue={mealDefaults.date || weekStart} min={weekStart} max={localISO(days[6])} required/></label><label>Mahlzeit<select name="meal_type" defaultValue={mealDefaults.type} onChange={e=>{setPickerGroup(groupForMeal(e.target.value));setMealFormType(e.target.value)}}><option value="dinner">Abendessen</option><option value="lunch">Mittagessen</option><option value="breakfast">Frühstück</option></select></label><label>Portionen<input name="servings" type="number" min="1" step="1" defaultValue="2"/></label><button className="button button-dark" disabled={busy}><Plus size={16}/> Hinzufügen</button></div>{mealFormType==='breakfast'&&<div className="breakfast-builder"><button type="button" className="button button-light" aria-expanded={breakfastOpen} onClick={()=>setBreakfastOpen(open=>!open)}>{breakfastOpen?'Frühstücks-Auswahl schließen':'Frühstück zusammenstellen – Brot, Aufstrich, Aufschnitt, Käse …'}</button>{breakfastOpen&&<QuickPick groups={[{key:'breakfast',label:'Frühstück',sections:breakfastSections(foods)}]} hint="Antippen, was ihr wollt – Mengen für 2 Personen, änderbar. Tag oben im Formular." busy={busy} submitLabel={n=>n+' fürs Frühstück eintragen'} onSubmit={items=>addFoodEntries(items,mealFormDate(),'breakfast')}/>}</div>}{recipePickerOpen&&<div className="recipe-picker">{groupChips(pickerGroup,setPickerGroup)}<div className="recipe-filters"><label className="recipe-search">Suchen<input type="search" value={pickerSearch} onChange={e=>setPickerSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}} placeholder="Name, Liste oder Zutat" aria-label="Rezepte durchsuchen"/></label><label>Sortieren<select value={pickerSort} onChange={e=>setPickerSort(e.target.value as RecipeSort)}>{recipeSortOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><small className="muted">{pickerRecipes.length} von {recipes.length} Rezepten</small></div><div className="recipe-picker-list">{pickerRecipes.length?pickerRecipes.map(recipe=><div key={recipe.id} className={'recipe-row recipe-pick'+(recipe.id===mealRecipeId?' selected':'')} role="button" tabIndex={0} aria-pressed={recipe.id===mealRecipeId} onClick={()=>{setMealRecipeId(recipe.id);setRecipePickerOpen(false)}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setMealRecipeId(recipe.id);setRecipePickerOpen(false)}}}><RecipeSummary recipe={recipe} photoUrl={recipeImage(recipe)} costText={recipeCostText(recipe)} health={healthOf.get(recipe.id)?.score??null}/>{recipe.id===mealRecipeId?<span className="recipe-pick-mark">Ausgewählt</span>:<span className="recipe-pick-mark">Wählen</span>}</div>):<p className="muted">Kein Rezept gefunden.{pickerGroup&&<> <button type="button" className="text-link" onClick={()=>setPickerGroup('')}>In allen Gruppen suchen</button></>}</p>}</div></div>}</div></form>}
          {expiryNotices.length>0&&<div className="panel expiry-panel"><div className="panel-head"><div><span className="eyebrow">MHD IM BLICK</span><h2>{expiryNotices.length} {expiryNotices.length===1?'Sache läuft':'Sachen laufen'} diese Woche ab</h2></div><Leaf size={20}/></div><ul className="expiry-list">{expiryNotices.map(n=><li key={n.item.id} className={n.expired?'expired':n.planned?'planned':'open'}><div><b>{n.item.name}</b><small>{n.expired?'abgelaufen seit '+dayLabel(n.date):'läuft '+dayLabel(n.date)+' ab'}</small></div>{n.planned?<span className="expiry-status">✓ eingeplant: {dayLabel(n.planned.date).split(',')[0]} · {n.planned.title}</span>:n.expired?<span className="expiry-status warn">bitte prüfen</span>:<button type="button" className="button button-light button-small" onClick={()=>setTab('cook')}><ChefHat size={15}/> Rezept dafür finden</button>}</li>)}</ul></div>}
          
          <div className="planner-grid">{days.map(d=>{const iso=localISO(d);const dayMeals=meals.filter(m=>m.meal_date===iso&&m.meal_type!=='week');const slotOpen=Boolean(slotForm?.startsWith(iso+'|'));return <div className={'planner-day'+(dayMeals.length||slotOpen?'':' empty')+(iso===todayISO()?' today':'')} key={d.toISOString()}><div className="planner-day-head"><div><b>{shortDate(d)}</b><small>{d.getDate()}.{d.getMonth()+1}.</small></div><button type="button" className="day-add" aria-expanded={dayAdd===iso} aria-label={'Zu '+shortDate(d)+' etwas hinzufügen'} onClick={()=>setDayAdd(dayAdd===iso?null:iso)}>{dayAdd===iso?<X size={15}/>:<Plus size={15}/>}</button></div>{dayAdd===iso&&<div className="day-add-menu">{(['Frühstück','Mittagessen','Abendessen'] as const).map(type=><div className="day-add-row" key={type}><small>{type}</small><button type="button" className="text-link" onClick={()=>openMealForm(iso,mealTypeValue(type))}>+ Gericht</button><button type="button" className="text-link" onClick={()=>{setSlotForm(iso+'|'+type);setDayAdd(null)}}>+ Lebensmittel</button></div>)}</div>}{(()=>{const due=expiryNotices.filter(n=>n.date===iso&&!n.expired&&!n.planned);return due.length?<p className="day-expiry">⚠ {due.map(n=>n.item.name).join(', ')} {due.length===1?'läuft':'laufen'} ab</p>:null})()}{!dayMeals.length&&!slotOpen&&dayAdd!==iso&&<p className="day-empty">Noch nichts geplant</p>}{(['Frühstück','Mittagessen','Abendessen'] as const).map(type=>{const slotMeals=dayMeals.filter(m=>m.meal_type===mealTypeValue(type));if(!slotMeals.length&&slotForm!==iso+'|'+type)return null;return <div className="meal-slot" key={type}><small>{type}</small>{slotMeals.map(m=>{const linkedRecipe=recipes.find(r=>r.id===m.recipe_id);return <div className="planned-meal-wrap" key={m.id}><div className="planned-meal-main" onClick={()=>linkedRecipe&&openDetails(linkedRecipe.id,m.id)} role={linkedRecipe?'button':undefined} tabIndex={linkedRecipe?0:undefined}><div className="planned-meal">{m.cooked_at?'✓ ':''}{linkedRecipe?.title || m.custom_title}{m.food_item_id?' · '+formatAmount(m.quantity===null?null:Number(m.quantity),m.unit):''}</div>{costLabel(m.id)&&<span className="meal-cost">{costLabel(m.id)}</span>}</div><button type="button" className="meal-more" aria-label="Aktionen für diesen Eintrag" aria-expanded={mealMenuId===m.id} onClick={()=>setMealMenuId(mealMenuId===m.id?null:m.id)}>⋯</button>{mealMenuId===m.id&&<div className="meal-menu">{linkedRecipe&&<button type="button" onClick={()=>{setMealMenuId(null);openDetails(linkedRecipe.id,m.id)}}><BookOpen size={13}/> Anleitung & Kosten</button>}<button type="button" onClick={()=>{setMealMenuId(null);setEditingMealId(editingMealId===m.id?null:m.id)}}><Edit3 size={13}/> Bearbeiten</button><button type="button" className="danger" onClick={()=>{setMealMenuId(null);deleteMeal(m)}}><Trash2 size={13}/> Löschen</button></div>}{editingMealId===m.id&&(m.food_item_id?<form className="meal-edit-form" onSubmit={saveMealEdit}><input type="hidden" name="title" value={m.custom_title||''}/><div className="form-row"><label>Menge<input name="quantity" inputMode="decimal" defaultValue={m.quantity??''}/></label><label>Einheit<input name="unit" defaultValue={m.unit||''}/></label></div><label>Datum<input name="meal_date" type="date" defaultValue={m.meal_date} required/></label><label>Mahlzeit<select name="meal_type" defaultValue={m.meal_type}><option value="breakfast">Frühstück</option><option value="lunch">Mittagessen</option><option value="dinner">Abendessen</option></select></label><div className="meal-edit-actions"><button className="button button-dark" disabled={busy}>Speichern</button><button className="button button-light" type="button" onClick={()=>setEditingMealId(null)}>Abbrechen</button></div></form>:<form className="meal-edit-form" onSubmit={saveMealEdit}><label>Gericht<input name="title" defaultValue={m.custom_title || linkedRecipe?.title || ''}/></label><label>Rezept<select name="recipe_id" defaultValue={m.recipe_id || ''}><option value="">Freies Gericht</option>{recipes.map(r=><option key={r.id} value={r.id}>{r.title}</option>)}</select></label><label>Datum<input name="meal_date" type="date" defaultValue={m.meal_date} required/></label><label>Mahlzeit<select name="meal_type" defaultValue={m.meal_type}><option value="breakfast">Frühstück</option><option value="lunch">Mittagessen</option><option value="dinner">Abendessen</option></select></label><label>Portionen<input name="servings" type="number" min="1" defaultValue={m.servings || 2}/></label><div className="meal-edit-actions"><button className="button button-dark" disabled={busy}>Speichern</button><button className="button button-light" type="button" onClick={()=>setEditingMealId(null)}>Abbrechen</button></div></form>)}</div>})}{slotForm===iso+'|'+type&&type==='Frühstück'?<QuickPick groups={[{key:'breakfast',label:'Frühstück',sections:breakfastSections(foods)}]} title="Frühstück zusammenstellen" hint="Antippen, was ihr wollt – Mengen für 2 Personen, änderbar." busy={busy} submitLabel={n=>n+' eintragen'} onSubmit={items=>addFoodEntries(items,iso,'breakfast')}/>:null}{slotForm===iso+'|'+type?<form className="meal-edit-form" onSubmit={e=>addFoodEntry(e,iso,mealTypeValue(type))}><label>{type==='Frühstück'?'Oder einzeln suchen':'Nahrungsmittel'}<FoodPicker foods={foods} name="food" placeholder="z. B. Apfel" autoFocus={type!=='Frühstück'} ariaLabel="Nahrungsmittel"/></label><div className="form-row"><label>Menge<input name="quantity" inputMode="decimal" placeholder="1"/></label><label>Einheit<input name="unit" placeholder="Stk"/></label></div><div className="meal-edit-actions"><button className="button button-dark" disabled={busy}>Hinzufügen</button><button className="button button-light" type="button" onClick={()=>setSlotForm(null)}>Abbrechen</button></div></form>:null}</div>})}</div>})}</div>
</section>}
        {tab === 'shopping' && <section><div className="page-heading"><div><h1>Einkaufsliste</h1></div></div>
          <div className="panel shopping-list-panel"><div className="panel-head"><div><span className="eyebrow">WOCHENEINKAUF</span><h2>{visibleShopping.length} Artikel · {openCount} offen</h2><small className="shopping-forecast">≈ {euro(shoppingTotal)}{shoppingMissing?' · '+shoppingMissing+' ohne Preis':''} · Vorrat ist schon abgezogen</small></div></div>
            <div className="shopping-view-switch"><button type="button" className={shoppingView==='check'?'selected':''} onClick={()=>setShoppingView('check')}>Abhaken</button><button type="button" className={shoppingView==='edit'?'selected':''} onClick={()=>setShoppingView('edit')}>Bearbeiten</button><button type="button" className={shoppingView==='recipes'?'selected':''} onClick={()=>setShoppingView('recipes')}>Nach Rezepten</button></div>
            {shoppingView==='check' && (visibleShopping.length ? <>
              <div className="shopping-progress"><div className="progress"><i style={{width:(doneCount/Math.max(1,visibleShopping.length)*100)+'%'}}/></div><small>{doneCount} von {visibleShopping.length} erledigt</small></div>
              {(()=>{const checkRow=(group:ShoppingGroup)=><div className={group.checked?'shopping-check-row checked':'shopping-check-row'} key={group.key}><button type="button" className={group.checked?'check-circle checked':'check-circle'} onClick={()=>toggleGroup(group)} aria-label={(group.checked?'Nicht mehr abgehakt: ':'Abhaken: ')+group.name}>{group.checked&&<Check size={13}/>}</button><div className="shopping-total-main" onClick={()=>toggleGroup(group)}><b>{group.name}</b><small>{amountText(group)}{group.pantry>0?' · '+niceAmount(group.pantry,group.unit)+' im Vorrat':''}</small></div>{(()=>{const line=shoppingCost(group);return line?<span className={line.basis==='missing'?'shopping-cost missing':'shopping-cost'}>{shoppingCostText(line)}</span>:null})()}</div>;const staples=visibleShopping.filter(group=>isStapleName(group.name));const regular=visibleShopping.filter(group=>!isStapleName(group.name));return <>{Object.entries(regular.reduce<Record<string,ShoppingGroup[]>>((acc,group)=>{(acc[group.aisle]??=[]).push(group);return acc},{})).map(([aisle,groups])=><div className="shopping-group" key={aisle}><h3>{aisle}</h3>{groups.map(checkRow)}</div>)}{staples.length>0&&<div className={'shopping-group staple-group'+(staplesOpen?'':' closed')}><h3><button type="button" className="food-category-toggle" aria-expanded={staplesOpen} onClick={()=>toggleStaples()}><span className="food-category-chevron"><ChevronDown size={15}/></span>Grundausstattung <small>{staples.filter(g=>!g.checked).length} · nur kaufen, wenn es fehlt</small></button></h3>{staplesOpen&&staples.map(checkRow)}</div>}</>})()}
              <div className="details-actions">{doneCount>0&&<button type="button" className="button button-light button-small" onClick={deleteCheckedShopping}><Trash2 size={14}/> Abgehakte löschen ({doneCount})</button>}{hiddenCount>0&&<button type="button" className="text-link" onClick={showHiddenShopping}>{hiddenCount} ausgeblendete wieder anzeigen</button>}</div>
            </> : <div className="empty-state"><ShoppingBasket size={30}/><b>Noch kein Einkaufsbedarf.</b><span>Plane Rezepte im Wochenplan oder ergänze unter „Bearbeiten“ eigene Artikel.</span>{hiddenCount>0&&<button type="button" className="text-link" onClick={showHiddenShopping}>{hiddenCount} ausgeblendete wieder anzeigen</button>}</div>)}
            {shoppingView==='edit' && <>
              <form onSubmit={addShoppingItem} className="food-add-form shopping-add-form"><label>Artikel<input name="name" placeholder="z. B. Paprika" required/></label><label>Menge<input name="quantity" type="number" min="0" step="0.1" placeholder="2" style={{width:80}}/></label><label>Einheit<input name="unit" placeholder="Stück" style={{width:80}}/></label><label>Kategorie<select name="aisle"><option>Obst & Gemüse</option><option>Fleisch & Fisch</option><option>Molkerei</option><option>Trockenware</option><option>Tiefkühl</option><option>Haushalt</option><option>Sonstiges</option></select></label><button className="button button-dark"><Plus size={16}/> Hinzufügen</button></form>
              {visibleShopping.length ? visibleShopping.map(group=>{const line=shoppingCost(group);const missingAmount=group.planLines.filter(l=>l.quantityMissing);return <div className="shopping-edit-row" key={group.key}>
                <div className="cost-line"><div><b>{group.name}{isStapleName(group.name)&&<span className="staple-tag">Grundausstattung</span>}</b><small>Bedarf: {group.needed===null?'Menge offen':niceAmount(group.needed,group.unit)} · Vorrat: {niceAmount(group.pantry,group.unit)||'0'} · Kaufen: {amountText(group)} · {[group.fromPlan?'aus dem Wochenplan':'',group.manualRows.length?'eigener Artikel':''].filter(Boolean).join(' + ')}</small></div><strong>{line?shoppingCostText(line):'–'}</strong></div>
                {missingAmount.map((l,i)=>l.kind==='recipe'&&l.ingredientId?<form className="food-add-form shopping-fix" key={'r'+i} onSubmit={e=>saveIngredientAmount(e,l.ingredientId!)}><small className="muted">⚠ Menge fehlt im Rezept „{l.recipeTitle}“ (für {String(l.recipeServings).replace('.',',')} Portionen):</small><input name="quantity" inputMode="decimal" placeholder="Menge" style={{width:80}} required/><input name="unit" defaultValue={group.unit||''} placeholder="Einheit" style={{width:80}}/><button className="button button-dark button-small">Speichern</button></form>:l.kind==='food'?<form className="food-add-form shopping-fix" key={'f'+i} onSubmit={e=>saveFoodEntryAmount(e,l.mealId)}><small className="muted">⚠ Menge fehlt im Wochenplan:</small><input name="quantity" inputMode="decimal" placeholder="Menge" style={{width:80}} required/><input name="unit" defaultValue={group.unit||''} placeholder="Einheit" style={{width:80}}/><button className="button button-dark button-small">Speichern</button></form>:null)}
                {line?.basis==='missing'&&<div className="shopping-fix"><small className="muted">⚠ Preis fehlt:</small> <ManualPriceForm foods={foods} householdId={household.id} foodId={line.foodId} foodName={group.name} defaultQuantity={null} defaultUnit={group.unit} defaultOrganic={priceOptions.preferOrganic} onSaved={refreshData} onError={setError}/></div>}
                {group.manualRows.map(row=><form className="food-add-form shopping-fix" key={row.id} onSubmit={e=>saveManualItem(e,row)}><small className="muted">Eigener Artikel:</small><input name="quantity" inputMode="decimal" defaultValue={row.quantity??''} placeholder="Menge" style={{width:80}}/><input name="unit" defaultValue={row.unit||''} placeholder="Einheit" style={{width:80}}/><button className="button button-light button-small">Speichern</button><span className="meal-actions"><button type="button" onClick={()=>deleteShoppingItem(row)} aria-label={row.name+' löschen'}><Trash2 size={13}/></button></span></form>)}
              </div>}) : <div className="empty-state"><ShoppingBasket size={30}/><b>Noch nichts auf der Liste.</b><span>Ergänze oben eigene Artikel oder plane Rezepte im Wochenplan.</span></div>}{showHiddenButton&&<div className="details-actions">{showHiddenButton}</div>}
            </>}
            {shoppingView==='recipes' && (meals.length||shopping.length ? <>{meals.map(meal=>{const recipe=recipes.find(r=>r.id===meal.recipe_id);const allLines=recipeDemand.filter(line=>line.mealId===meal.id);const lines=allLines.filter(line=>!hiddenKeys.has(shoppingKey(line.name,line.unit)));if(allLines.length&&!lines.length)return null;return <div className="recipe-shopping-card" key={meal.id}><div className="recipe-shopping-head"><div><b>{meal.custom_title||recipe?.title||'Freies Gericht'}</b><small>{new Date(meal.meal_date+'T12:00:00').toLocaleDateString('de-DE',{weekday:'long',day:'2-digit',month:'2-digit'})} · {mealLabel(meal.meal_type)} · {meal.servings} Portionen</small></div><span>{recipe?'Rezept':meal.food_item_id?'Einzeln':'Ohne Rezept'}{costLabel(meal.id)?' · '+costLabel(meal.id):''}</span></div>{lines.length?lines.map((line,i)=><div className="recipe-ingredient-line" key={meal.id+'-'+i}><span>{line.name}</span><b>{line.quantity===null?'Menge offen':niceAmount(line.quantity,line.unit)}</b></div>):<p className="muted">{recipe?'Für dieses Rezept sind noch keine Zutaten hinterlegt.':meal.food_item_id?'Menge offen.':'Freies Gericht – keine Zutatenliste vorhanden.'}</p>}</div>})}{shopping.length>0&&<div className="recipe-shopping-card"><div className="recipe-shopping-head"><div><b>Manuell hinzugefügt</b><small>Artikel, die ihr unabhängig von Rezepten ergänzt habt</small></div><span>{shopping.length} Artikel</span></div>{shopping.map(item=><div className="recipe-ingredient-line" key={item.id}><button className={item.checked?'check-circle checked':'check-circle'} onClick={()=>toggleShopping(item)} aria-label="Manuellen Artikel abhaken">{item.checked&&<Check size={13}/>}</button><span>{item.name}</span><b>{item.quantity==null?'Menge offen':niceAmount(item.quantity,item.unit,{shop:true})}{(()=>{const text=shoppingCostText(estimateCost({name:item.name,food_item_id:null,quantity:item.quantity===null?null:Number(item.quantity),unit:item.unit},foods,foodPrices,priceOptions));return text?' · '+text:''})()}</b></div>)}</div>}{showHiddenButton&&<div className="details-actions">{showHiddenButton}</div>}</> : <div className="empty-state"><BookOpen size={30}/><b>Noch keine Rezepte im Wochenplan.</b><span>Wähle im Wochenplan ein gespeichertes Rezept aus.</span></div>)}
          </div></section>}
        {tab === 'cook' && (()=>{const soon=localISO(new Date(Date.now()+3*86400000));const all=recipes.map(r=>({recipe:r,title:r.title,rating:r.rating??null,match:matchRecipeToPantry(r.recipe_ingredients??[],pantry,foods,soon)})).filter(x=>x.match.total>0);const complete=all.filter(x=>x.match.complete);const shown=complete.filter(x=>!cookGroup||(cookGroup==='-'?!x.recipe.category:x.recipe.category===cookGroup)).sort((a,b)=>cookSort==='standard'?compareMatches(a,b):compareRecipes(cookSort)(a.recipe,b.recipe));const completeCount=complete.length;const almost=all.filter(x=>isAlmost(x.match)).filter(x=>!cookGroup||(cookGroup==='-'?!x.recipe.category:x.recipe.category===cookGroup)).sort((a,b)=>cookSort==='standard'?compareMatches(a,b):compareRecipes(cookSort)(a.recipe,b.recipe));const foodFor=(name:string)=>foods.find(f=>baseKey(f.name)===baseKey(name));const ideaRows=(ideas??[]).map(idea=>({idea,match:matchRecipeToPantry(idea.ingredients.map(i=>({food_item_id:foodFor(i.name)?.id??null,name:i.name,quantity:i.quantity,unit:i.unit})),pantry,foods,soon)})).filter(x=>x.match.missing.length<=3).sort((a,b)=>a.match.missing.length-b.match.missing.length||b.match.expiringUsed.length-a.match.expiringUsed.length);const ideaCount=new Set((ideas??[]).map(i=>i.course)).size;const ideaShown=pickByCourse(ideaRows,row=>row.idea.course,ideaCount>=3?6:ideaCount===2?4:3);return <section><div className="page-heading"><div><h1>Was kochen?</h1></div></div>
          <div className="panel cook-panel"><div className="panel-head"><div><span className="eyebrow">AUS EUREN REZEPTEN</span><h2>{completeCount} {completeCount===1?'Rezept geht':'Rezepte gehen'} mit dem, was da ist</h2></div><Warehouse size={20}/></div>
            <p className="muted cook-hint">Oben stehen Rezepte, für die alle Zutaten da sind, darunter solche, denen nur eine Zutat fehlt. Grundausstattung (Salz, Öl, Gewürze …) zählt als vorhanden, optionale Zutaten zählen nicht, und wo die Einheit passt, wird geprüft, ob die Menge reicht. Was bald abläuft, rutscht nach vorn.</p>
            {groupChips(cookGroup,setCookGroup,{all:completeCount,of:g=>complete.filter(x=>x.recipe.category===g).length,none:complete.filter(x=>!x.recipe.category).length})}
            {completeCount>1&&<div className="recipe-filters"><label>Sortieren<select value={cookSort} onChange={e=>setCookSort(e.target.value as RecipeSort)}>{recipeSortOptions.map(([value,label])=><option key={value} value={value}>{value==='standard'?'Passend (bald Ablaufendes zuerst)':label}</option>)}</select></label></div>}
            
            {!pantry.length?<div className="empty-state"><Warehouse size={25}/><b>Der Vorrat ist noch leer</b><span>Trag unter „Vorrat“ ein, was ihr da habt – dann gibt es hier Vorschläge.</span></div>:!shown.length?<div className="empty-state"><ChefHat size={25}/><b>{completeCount?'In dieser Gruppe ist gerade nichts komplett da':'Für kein Rezept ist gerade alles da'}</b><span>{completeCount?'Tipp auf „Alle“, um die anderen Gruppen zu sehen.':(almost.length?'Darunter stehen Rezepte, denen nur eine Zutat fehlt – und weiter unten gibt es KI-Ideen.':'Unten bei den KI-Ideen gibt es Gerichte aus eurem Vorrat, bei denen höchstens 3 Zutaten fehlen.')}</span></div>:<>{shown.slice(0,cookShow).map(({recipe,match})=>{return <div className="recipe-card-editable cook-row" key={recipe.id}><div className="recipe-row"><RecipeSummary recipe={recipe} photoUrl={recipeImage(recipe)} costText={recipeCostText(recipe)} health={healthOf.get(recipe.id)?.score??null}/></div><div className="cook-match"><span className="cook-match-text"><b>✓ Alle {match.total} Zutaten da</b></span>{match.expiringUsed.length>0&&<span className="expiry-tag">verbraucht bald Ablaufendes: {match.expiringUsed.join(', ')}</span>}</div><div className="cook-actions"><button type="button" className="button button-light button-small" onClick={()=>planRecipe(recipe)}><CalendarDays size={15}/> In den Wochenplan</button><button type="button" className="text-link" onClick={()=>openDetails(recipe.id,null)}>Anleitung</button></div></div>})}{shown.length>cookShow&&<button type="button" className="text-link cook-more" onClick={()=>setCookShow(cookShow+12)}>Weitere {Math.min(12,shown.length-cookShow)} von {shown.length-cookShow} zeigen</button>}</>}
            {pantry.length>0&&almost.length>0&&<div className="cook-almost"><h3>Fast komplett · es fehlt nur eine Zutat</h3><p className="muted cook-hint">Plant ihr eins davon ein, steht die fehlende Zutat auf der Einkaufsliste.</p>{almost.slice(0,almostShow).map(({recipe,match})=><div className="recipe-card-editable cook-row" key={recipe.id}><div className="recipe-row"><RecipeSummary recipe={recipe} photoUrl={recipeImage(recipe)} costText={recipeCostText(recipe)} health={healthOf.get(recipe.id)?.score??null}/></div><div className="cook-match"><span className="cook-match-text"><b>{match.have} von {match.total} Zutaten da</b> <span className="missing-tag">fehlt</span> {missingText(match.missing[0])}</span>{match.expiringUsed.length>0&&<span className="expiry-tag">verbraucht bald Ablaufendes: {match.expiringUsed.join(', ')}</span>}</div><div className="cook-actions"><button type="button" className="button button-light button-small" onClick={()=>planRecipe(recipe)}><CalendarDays size={15}/> In den Wochenplan</button><button type="button" className="text-link" onClick={()=>openDetails(recipe.id,null)}>Anleitung</button></div></div>)}{almost.length>almostShow&&<button type="button" className="text-link cook-more" onClick={()=>setAlmostShow(almostShow+10)}>Weitere {Math.min(10,almost.length-almostShow)} von {almost.length-almostShow} zeigen</button>}</div>}
          </div>
          <div className="panel cook-panel cook-ai"><div className="panel-head"><div><span className="eyebrow">KI-IDEEN</span><h2>Neue Ideen aus eurem Vorrat</h2></div><Sparkles size={20}/></div>
            <p className="muted cook-hint">Die KI schlägt Gerichte vor, die hauptsächlich aus eurem Vorrat bestehen – bald Ablaufendes zuerst, eure Haushaltsregeln gelten, höchstens 3 Zutaten fehlen. Kostenlos über Cloudflare, nur auf Knopfdruck.</p>
            <div className="group-chips course-chips" role="group" aria-label="Was soll die KI suchen?">{ideaCourses.map(course=><button type="button" key={course} className={'group-chip'+(courses.includes(course)?' active':'')} aria-pressed={courses.includes(course)} onClick={()=>toggleCourse(course)}>{courses.includes(course)&&<Check size={12}/>}{course}</button>)}</div>
            {!courses.length&&<p className="muted cook-hint">Wähle mindestens eins aus.</p>}
            <button type="button" className="button button-dark" disabled={ideasBusy||!pantry.length||!courses.length} onClick={loadIdeas}>{ideasBusy?<LoaderCircle size={16}/>:<Sparkles size={16}/>} {ideasBusy?'Die KI denkt nach …':ideas?'Neue KI-Ideen erzeugen':'KI-Ideen erzeugen'}</button>
            {ideasError&&<div className="alert error"><span>{ideasError}</span></div>}
            {ideas&&!ideaRows.length&&!ideasBusy&&<div className="empty-state"><Sparkles size={25}/><b>Keine passende Idee dabei</b><span>Bei allen Vorschlägen hätten zu viele Zutaten gefehlt – einfach nochmal erzeugen.</span></div>}
            {ideaShown.length>0&&<div className="idea-list">{ideaShown.map(({idea,match})=>{const missingNames=new Set(match.missing.map(m=>baseKey(m.name)));const minutes=(idea.prepMinutes??0)+(idea.cookMinutes??0);const saved=savedIdeas[idea.title];return <article className="idea-card" key={idea.title}><div className="idea-head"><b>{idea.title}</b><span className="recipe-badges">{idea.course&&<span className="badge group">{idea.course}</span>}{idea.group&&idea.group!==idea.course&&<span className="badge group">{idea.group}</span>}{idea.histamine.score!==null&&<span className={'badge histamine h'+(idea.histamine.score>=7?'good':idea.histamine.score>=4?'mid':'bad')} title={idea.histamine.note??undefined}>Histamin {formatScore(idea.histamine.score)}/10</span>}</span></div>{idea.description&&<p>{idea.description}</p>}<small className="muted">{idea.servings} Portionen{minutes?' · ⏱ '+minutes+' Min':''} · {match.missing.length?match.missing.length+' fehlt':'alles da'}{match.expiringUsed.length?' · verbraucht '+match.expiringUsed.join(', '):''}</small><ul className="idea-ingredients">{idea.ingredients.map(i=>{const miss=missingNames.has(baseKey(i.name));return <li key={i.name} className={miss?'missing':''}><span>{i.quantity!==null?niceAmount(i.quantity,i.unit):''}</span> {i.name}{miss&&<span className="missing-tag">fehlt</span>}</li>})}</ul><details className="idea-steps"><summary>Anleitung ({idea.steps.length} Schritte)</summary><ol>{idea.steps.map((step,n)=><li key={n}>{step}</li>)}</ol></details><div className="cook-actions">{saved?<span className="saved-tag"><Check size={14}/> In der Rezeptliste</span>:<button type="button" className="button button-light button-small" disabled={busy} onClick={()=>saveIdea(idea)}><Plus size={15}/> Als Rezept speichern</button>}</div></article>})}</div>}
          </div>
        </section>})()}
        {tab === 'pantry' && <section><div className="page-heading"><div><h1>Dein Vorrat</h1></div></div><div className={'shopping-layout'+(planCollapsed.pantryAdd?' add-collapsed':'')}><div className={'panel add-panel'+(planCollapsed.pantryAdd?' collapsed':'')}>{addPanelHead('pantryAdd','Was habt ihr da?')}<form className="stack-form add-panel-body" onSubmit={addPantryItem}><label>Zutat<FoodPicker foods={foods} name="name" allowFree required placeholder="z. B. Kartoffeln" ariaLabel="Zutat"/></label><div className="form-row"><label>Menge<input name="quantity" type="number" min="0" step="0.1" placeholder="1"/></label><label>Einheit<input name="unit" placeholder="kg"/></label></div><label className="inline-check"><input type="checkbox" name="is_organic"/> Bio <small className="muted">(zählt für Rezepte wie die normale Variante)</small></label><label>Mindesthaltbar bis<input name="best_before" type="date"/></label><label>Lagerort<select name="storage_location"><option>Vorratsschrank</option><option>Kühlschrank</option><option>Gefrierfach</option><option>Keller</option></select></label><button className="button button-dark button-full"><Plus size={16}/> Zum Vorrat</button></form></div><div className="panel shopping-list-panel"><div className="panel-head"><div><span className="eyebrow">EURE ZUTATEN</span><h2>{pantry.length} Vorratsartikel</h2></div><Search size={19}/></div>{pantry.length?(()=>{const today=todayISO();const soon=localISO(new Date(Date.now()+3*86400000));const order=['Kühlschrank','Gefrierfach','Vorratsschrank'];const groups=new Map<string,PantryItem[]>();for(const item of pantry){const place=item.storage_location||'Vorratsschrank';groups.set(place,[...(groups.get(place)??[]),item])}const names=[...groups.keys()].sort((a,b)=>(order.indexOf(a)+1||9)-(order.indexOf(b)+1||9)||a.localeCompare(b,'de'));return names.map(place=>{const items=groups.get(place)!;const closed=pantryCollapsed.includes(place);const expiring=items.filter(i=>i.best_before&&i.best_before<=soon).length;return <div className={'pantry-group'+(closed?' closed':'')} key={place}><button type="button" className="food-category-toggle pantry-group-toggle" aria-expanded={!closed} onClick={()=>togglePantryGroup(place)}><ChevronDown size={15} className="food-category-chevron"/><b>{place}</b><small>{items.length}</small>{expiring>0&&<span className="expiry-tag">{expiring} bald ablaufend</span>}</button>{!closed&&items.map(item=>{const expired=Boolean(item.best_before&&item.best_before<today);const expSoon=Boolean(item.best_before&&item.best_before<=soon);return <div className={'pantry-row'+(expSoon?' expiring':'')} key={item.id}><div className="pantry-name"><b>{item.name}{item.is_organic&&<span className="bio-tag">Bio</span>}{expSoon&&<span className="expiry-tag">{expired?'abgelaufen':'läuft bald ab'}</span>}</b><small>{item.best_before?'MHD '+new Date(item.best_before+'T12:00:00').toLocaleDateString('de-DE'):'ohne MHD'}</small></div><button type="button" className="pantry-amount" aria-expanded={editingPantryId===item.id} aria-label={'Menge, MHD und Lagerort von '+item.name+' ändern'} onClick={()=>setEditingPantryId(editingPantryId===item.id?null:item.id)}>{niceAmount(item.quantity,item.unit)||'Menge?'}</button>{editingPantryId===item.id&&<PantryEditor item={item} busy={busy} onSave={changes=>savePantryItem(item,changes)} onDelete={()=>deletePantryItem(item)} onCancel={()=>setEditingPantryId(null)}/>}</div>})}</div>})})():<div className="empty-state"><Warehouse size={30}/><b>Noch ist der Vorrat leer.</b><span>Trage eure Zutaten ein, damit wir sie beim Planen berücksichtigen können.</span></div>}</div></div></section>}
        {tab === 'foods' && <section>
          <div className="page-heading"><div><h1>Nahrungsmittel</h1></div></div>
          <div className={'shopping-layout'+(planCollapsed.foodAdd?' add-collapsed':'')}>
            <form className={'panel add-panel stack-form'+(planCollapsed.foodAdd?' collapsed':'')} onSubmit={addFood}>{addPanelHead('foodAdd','Nahrungsmittel anlegen')}<div className="add-panel-body">
              <label>Name<input name="name" placeholder="z. B. Hähnchenbrustfilet" required/></label>
              <label>Kategorie<select name="category">{foodCategories.map(category=><option key={category}>{category}</option>)}</select></label>
              <label>Standardeinheit<input name="default_unit" placeholder="z. B. g, ml, Stück"/></label><div className="form-row"><label>Übliche Packung<input name="pack_quantity" inputMode="decimal" placeholder="z. B. 250"/></label><label>Einheit<input name="pack_unit" placeholder="g"/></label></div><label>Notiz<input name="notes" placeholder="Optional"/></label>
              <button className="button button-dark button-full"><Plus size={16}/> Nahrungsmittel speichern</button></div></form>
            <div className="panel shopping-list-panel"><div className="panel-head"><div><h2>{foods.length} Einträge</h2></div></div>
              <label className="list-search"><Search size={15}/><input type="search" value={foodSearch} onChange={e=>setFoodSearch(e.target.value)} placeholder="Nahrungsmittel suchen …" aria-label="Nahrungsmittel suchen"/></label>
              {(()=>{const searching=foodSearch.trim().length>0;const grouped=Object.entries(foods.filter(f=>f.name.toLocaleLowerCase('de-DE').includes(foodSearch.toLocaleLowerCase('de-DE')) || f.category.toLocaleLowerCase('de-DE').includes(foodSearch.toLocaleLowerCase('de-DE'))).reduce<Record<string,FoodItem[]>>((groups,food)=>{ (groups[food.category] ??= []).push(food); return groups },{})).sort(([a],[b])=>{const ia=foodCategories.indexOf(a),ib=foodCategories.indexOf(b);return (ia<0?99:ia)-(ib<0?99:ib)||a.localeCompare(b,'de-DE')});const allClosed=grouped.length>0&&grouped.every(([category])=>collapsedGroups.includes(category));return <>{!searching&&grouped.length>1&&<div className="food-collapse-all"><button type="button" className="text-link" onClick={()=>saveCollapsed(allClosed?[]:grouped.map(([category])=>category))}>{allClosed?'Alle aufklappen':'Alle zuklappen'}</button></div>}{grouped.map(([category,items])=>{const closed=!searching&&collapsedGroups.includes(category);return <div className={closed?'food-category closed':'food-category'} key={category}><h3><button type="button" className="food-category-toggle" aria-expanded={!closed} onClick={()=>saveCollapsed(closed?collapsedGroups.filter(c=>c!==category):[...collapsedGroups,category])}><span className="food-category-chevron"><ChevronDown size={15}/></span>{category} <small>{items.length}</small></button></h3>{!closed&&items.map(food=><div className="food-row" key={food.id}>{(()=>{const rows=foodPrices.filter(p=>p.food_item_id===food.id);const price=rows[0];return <><div className="pantry-name"><b>{food.name}{food.is_staple&&<span className="staple-tag">Grundausstattung</span>}{food.source_name==='KI'&&<span className="ai-tag" title="Von der KI für ein Rezept angelegt">KI</span>}</b><small>{[food.typical_package_quantity ? 'Packung '+niceAmount(Number(food.typical_package_quantity),food.typical_package_unit) : '', price ? retailerName(price.retailer_code)+(price.is_organic?' (Bio)':'')+' · '+new Date(price.observed_at+'T12:00:00').toLocaleDateString('de-DE') : '', rows.length>1 ? rows.length+' Preise' : ''].filter(Boolean).join(' · ')}</small>{editingFoodId===food.id&&<div className="food-row-actions"><select className="food-group-select" value={food.category} onChange={e=>changeFoodCategory(food,e.target.value)} aria-label={'Gruppe von '+food.name}>{(foodCategories.includes(food.category)?foodCategories:[...foodCategories,food.category]).map(category=><option key={category}>{category}</option>)}</select><button type="button" className="text-link staple-toggle" onClick={()=>toggleStaple(food)}>{food.is_staple?'Keine Grundausstattung':'Als Grundausstattung markieren'}</button><form className="food-pack-form" key={food.id+':'+(food.typical_package_quantity??'')+(food.typical_package_unit??'')} onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);saveTypicalPack(food,String(f.get('pack_quantity')||''),String(f.get('pack_unit')||''))}}><label>Übliche Packung<input name="pack_quantity" inputMode="decimal" defaultValue={food.typical_package_quantity!=null?String(Number(food.typical_package_quantity)).replace('.',','):''} placeholder="250" aria-label={'Übliche Packung von '+food.name}/></label><input name="pack_unit" defaultValue={food.typical_package_unit??''} placeholder="g" aria-label={'Einheit der Packung von '+food.name}/><button className="button button-light button-small">Übernehmen</button></form></div>}</div>{price ? <span className="food-price">{euro(Number(price.price_eur))}<small>{price.package_quantity!==null?niceAmount(Number(price.package_quantity),price.package_unit):''}</small></span> : <span className="food-source">Preis folgt per Bon</span>}<button type="button" className="food-edit" aria-expanded={editingFoodId===food.id} aria-label={'Gruppe, Packung und Grundausstattung von '+food.name+' ändern'} onClick={()=>setEditingFoodId(editingFoodId===food.id?null:food.id)}>{editingFoodId===food.id?<Check size={14}/>:<Edit3 size={14}/>}</button></>})()}</div>)}</div>})}</>})()}
            </div></div><div className="notice-card"><Sparkles size={18}/><span>Für 58 Nahrungsmittel sind bereits recherchierte Referenzpreise hinterlegt. Sie stammen aus einer Online-Preiserhebung (Juni 2026), können regional abweichen und werden mit euren Einkaufsbons nach und nach durch echte Ladenpreise ergänzt.</span></div>
          </section>}
        {tab === 'recipes' && <section><div className="page-heading"><div><h1>Rezepte</h1></div></div><div className={'shopping-layout'+(planCollapsed.newRecipe?' add-collapsed':'')}><form className={'panel add-panel stack-form'+(planCollapsed.newRecipe?' collapsed':'')} onSubmit={addRecipe}>{addPanelHead('newRecipe','Gericht speichern')}<div className="add-panel-body"><label>Name<input name="title" placeholder="z. B. Hähnchen-Gemüse-Pfanne" required/></label><label>Kurzbeschreibung<input name="description" placeholder="Was macht das Gericht besonders?"/></label><div className="form-row"><label>Portionen<input name="servings" type="number" min="1" defaultValue="2"/></label><label>Vorbereitung (Min.)<input name="prep_minutes" type="number" min="0" placeholder="15"/></label></div><label>Kochzeit (Min.)<input name="cook_minutes" type="number" min="0" placeholder="25"/></label><label>Gruppe<select name="category" defaultValue=""><option value="">Automatisch (die KI ordnet ein)</option>{recipeGroups.map(group=><option key={group} value={group}>{group}</option>)}</select></label><IngredientPicker key={'new-'+newRecipePicker} foods={foods} initial={[]} title="Zutaten aus dem Nahrungsmittel-Katalog" hint="Suchen, Zutaten anhaken und die Menge eintragen. Ohne Menge erscheint später „Menge offen“. Die KI ergänzt nach dem Speichern fehlende Gewürze und Zutaten (markiert mit „KI“)."/><button className="button button-dark button-full" disabled={busy}><Plus size={16}/> Rezept speichern</button></div></form><div className="panel shopping-list-panel"><div className="panel-head"><div><h2>{recipes.length} Rezepte</h2></div>{!aiProgress&&recipes.some(recipeIncomplete)&&<button type="button" className="text-link ai-complete" title="Anleitung, Mengen, Kochzeit und Histamin ergänzen" onClick={()=>completeRecipes(recipes.filter(recipeIncomplete))}><Sparkles size={14}/> {recipes.filter(recipeIncomplete).length} mit KI ergänzen</button>}</div>{aiProgress&&<div className="notice-card"><Sparkles size={18}/><span>{aiProgress}</span></div>}{histamineRun&&<div className="notice-card histamine-run"><Sparkles size={18}/><span>{histamineRun.paused?'Histamin-Neuschätzung pausiert: Das kostenlose KI-Tageskontingent ist aufgebraucht. Ab 1 Uhr nachts geht es von selbst weiter ('+(histamineRun.total-histamineRun.done)+' Rezepte offen).':histamineRun.done>=histamineRun.total?'✓ Histamin für '+histamineRun.total+' Rezepte neu geschätzt – Erdbeeren, Zitrus & Co. werden jetzt fest berücksichtigt.':'Histamin wird neu geschätzt (Erdbeeren, Zitrus & Co. jetzt fest berücksichtigt): '+histamineRun.done+' von '+histamineRun.total+' Rezepten … Von Hand gesetzte Werte bleiben.'}</span></div>}<label className="list-search recipe-list-search"><Search size={15}/><input type="search" value={recipeSearch} onChange={e=>setRecipeSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setRecipeSearch('')}} placeholder="Rezept, Liste oder Zutat suchen …" aria-label="Rezepte durchsuchen"/>{recipeSearch&&<button type="button" className="list-search-clear" aria-label="Suche leeren" onClick={()=>setRecipeSearch('')}>✕</button>}</label>{groupChips(recipeGroupFilter,setRecipeGroupFilter,recipeSearch.trim()?recipeSearchCounts:undefined)}<div className="recipe-filters"><label>Sortieren<select value={recipeSort} onChange={e=>setRecipeSort(e.target.value as RecipeSort)}>{recipeSortOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>{(recipeGroupFilter||recipeSearch.trim())&&<small className="muted recipe-search-count">{filteredRecipes.length} von {recipes.length} Rezepten</small>}</div>{filteredRecipes.length?filteredRecipes.map(recipe=><div className="recipe-card-editable" key={recipe.id}><div className="recipe-row recipe-open" role="button" tabIndex={0} aria-label={recipe.title+' öffnen'} onClick={()=>openDetails(recipe.id,null)} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();openDetails(recipe.id,null)}}}><RecipeSummary recipe={recipe} photoUrl={recipeImage(recipe)} costText={recipeCostText(recipe)} health={healthOf.get(recipe.id)?.score??null}/><button type="button" className="meal-more" aria-label={'Aktionen für '+recipe.title} aria-expanded={recipeMenuId===recipe.id} onClick={e=>{e.stopPropagation();setRecipeMenuId(recipeMenuId===recipe.id?null:recipe.id)}}>⋯</button>{recipeMenuId===recipe.id&&<div className="meal-menu" onClick={e=>e.stopPropagation()}><button type="button" onClick={()=>{setRecipeMenuId(null);openDetails(recipe.id,null)}}><BookOpen size={13}/> Anleitung & Kosten</button><button type="button" onClick={()=>{setRecipeMenuId(null);setEditingRecipeId(editingRecipeId===recipe.id?null:recipe.id)}}><Edit3 size={13}/> Bearbeiten</button><button type="button" className="danger" onClick={()=>{setRecipeMenuId(null);deleteRecipe(recipe)}}><Trash2 size={13}/> Löschen</button></div>}</div>{editingRecipeId===recipe.id&&<form className="recipe-edit-form" onSubmit={saveRecipeEdit}><label>Name<input name="title" defaultValue={recipe.title} required/></label><label>Kurzbeschreibung<input name="description" defaultValue={recipe.description||''}/></label><div className="form-row"><label>Portionen<input name="servings" type="number" min="1" defaultValue={recipe.servings}/></label><label>Vorbereitung (Min.)<input name="prep_minutes" type="number" min="0" defaultValue={recipe.prep_minutes??''}/></label><label>Kochzeit (Min.)<input name="cook_minutes" type="number" min="0" defaultValue={recipe.cook_minutes??''}/></label></div><label>Gruppe<select name="category" defaultValue={recipe.category||''}><option value="">Keine Gruppe (die KI ordnet beim nächsten Ergänzen ein)</option>{recipeGroups.map(group=><option key={group} value={group}>{group}</option>)}{recipe.category&&!(recipeGroups as readonly string[]).includes(recipe.category)&&<option value={recipe.category}>{recipe.category}</option>}</select></label><div className="form-row"><label>Histamin 1–10 (z. B. 6,5)<input name="histamine_score" inputMode="decimal" defaultValue={recipe.histamine_score!=null?String(Number(recipe.histamine_score)).replace('.',','):''}/></label><label>Bewertung 1–10 (z. B. 6,7)<input name="rating" inputMode="decimal" defaultValue={recipe.rating!=null?String(Number(recipe.rating)).replace('.',','):''}/></label></div><div className="recipe-photo-edit">{recipe.photo_path&&photoUrls[recipe.photo_path]&&<img className="recipe-thumb large" src={photoUrls[recipe.photo_path]} alt={'Foto von '+recipe.title}/>}<label>Foto{recipe.photo_path?' ersetzen':' hinzufügen'}<input name="photo" type="file" accept="image/*"/></label>{recipe.photo_path&&<label className="inline-check"><input type="checkbox" name="remove_photo"/> Foto entfernen</label>}</div><IngredientPicker foods={foods} initial={recipe.recipe_ingredients||[]} title="Zutaten und Mengen" hint="Vorhandene Zutaten stehen oben. Häkchen entfernen, um Zutaten zu löschen – auch die von der KI ergänzten (markiert mit „KI“). Weitere Zutaten über die Suche hinzufügen."/><div className="meal-edit-actions"><button className="button button-dark" disabled={busy}>Änderungen speichern</button><button className="button button-light" type="button" onClick={()=>setEditingRecipeId(null)}>Abbrechen</button></div></form>}</div>):recipes.length?<div className="empty-state"><Search size={30}/><b>Kein Rezept gefunden.</b><span>{recipeSearch.trim()?'Nichts passt zu „'+recipeSearch.trim()+'“'+(recipeGroupFilter?' in dieser Gruppe':'')+'.':'In dieser Gruppe ist kein Rezept.'}</span>{recipeSearch.trim()&&<button type="button" className="button button-light button-small" onClick={()=>{setRecipeSearch('');setRecipeGroupFilter('')}}>Suche zurücksetzen</button>}</div>:<div className="empty-state"><BookOpen size={30}/><b>Noch keine Rezepte gespeichert.</b><span>Füge links euer erstes Lieblingsgericht hinzu.</span></div>}</div></div><div className="preference-chips">{settings?.histamine_low_enabled&&<span><Leaf size={14}/> Histaminbewusst</span>}{settings?.tomato_free_enabled&&<span>Tomatenfrei</span>}{settings?.cream_free_enabled&&<span>Sahnefrei</span>}{settings?.vegetable_rich_enabled&&<span>Gemüsereich</span>}</div><small className="muted page-note">Thermomix-Rezepte: Zutaten und Mengen bleiben wie in Cookidoo – die KI ergänzt nur die Anleitung für Herd und Ofen („In Cookidoo öffnen“ im Rezept).</small></section>}
        {tab === 'receipts' && <ReceiptScanner householdId={household.id} userId={session.user.id} onDone={refreshData} />}
        {tab === 'prices' && <section><div className="page-heading"><div><h1>Supermarktpreise</h1></div></div>{(()=>{const withPrices=retailerCards.filter(([code])=>foodPrices.some(p=>p.retailer_code===code));const without=retailerCards.filter(([code])=>!foodPrices.some(p=>p.retailer_code===code));return <div className="retailer-strip-wrap"><div className="retailer-strip">{withPrices.map(([code,name])=>{const rows=foodPrices.filter(p=>p.retailer_code===code);const fromReceipts=rows.filter(p=>p.source_name.startsWith('Kassenbon')).length;return <div className="retailer-chip" key={code} title={fromReceipts?fromReceipts+' vom Kassenbon':'Referenzpreise'}><span className="retailer-logo">{name.slice(0,1)}</span><b>{name}</b><small>{rows.length}{fromReceipts?' · '+fromReceipts+' Bon':''}</small></div>})}</div>{without.length>0&&<small className="muted retailer-none">Noch keine Preise: {without.map(([,name])=>name).join(', ')}</small>}</div>})()}<div className="panel price-catalog-panel"><div className="panel-head"><div><span className="eyebrow">EURE PREISE</span><h2>{foodPrices.length} Preise für {new Set(foodPrices.map(p=>p.food_item_id)).size} Nahrungsmittel</h2><small className="muted">Je Nahrungsmittel ein Preis pro Supermarkt, Bio und normal getrennt. Ein neuer Bon oder Preis desselben Markts ersetzt den alten. Einkaufsliste und Budget rechnen mit dem Mittelwert über die Märkte{priceOptions.preferOrganic?' (Bio bevorzugt)':''}.</small></div><CircleDollarSign size={20}/></div>{foods.filter(food=>foodPrices.some(p=>p.food_item_id===food.id)).map(food=>{const rows=foodPrices.filter(p=>p.food_item_id===food.id).sort((a,b)=>Number(Boolean(a.is_organic))-Number(Boolean(b.is_organic))||retailerName(a.retailer_code).localeCompare(retailerName(b.retailer_code),'de-DE'));return <div className="price-food" key={food.id}><b className="price-food-name">{food.name}{rows.length>1&&<small> · {rows.length} Preise</small>}</b>{rows.map(price=>{const quantity=price.package_quantity===null?null:Number(price.package_quantity);return <div className="price-catalog-row" key={price.id}><div className="pantry-name"><b>{retailerName(price.retailer_code)}{price.is_organic&&<span className="bio-tag">Bio</span>}</b><small>{price.source_name} · {new Date(price.observed_at+'T12:00:00').toLocaleDateString('de-DE')}</small>{canSplitToOne(quantity,price.package_unit)&&<button type="button" className="text-link" onClick={()=>splitExistingPrice(price,food.name)}>Auf 1 {price.package_unit||'Stk'} runterrechnen (= {euro(splitToOne(Number(price.price_eur),quantity!,price.package_unit).price)})</button>}</div><div className="price-catalog-value"><b>{euro(Number(price.price_eur))}</b><small>{quantity!==null?niceAmount(quantity,price.package_unit):''}</small></div></div>})}</div>})}</div><div className="notice-card"><Store size={19}/><span>Online recherchierte Referenzpreise können je nach Filiale, Marke, Packungsgröße und Aktionswoche abweichen. Ein Kassenbon ersetzt den Referenzpreis desselben Markts durch den echten Ladenpreis. „Bio“ wird bei allen Produkten erkannt und als eigener Preis desselben Nahrungsmittels gespeichert. Nicht belegte Preise bleiben leer – wir schätzen sie nicht einfach.</span></div></section>}
        {tab === 'settings' && <section><div className="page-heading"><div><h1>Einstellungen</h1></div></div><div className="panel settings-panel settings-display"><div className="setting-block"><span className="eyebrow">DARSTELLUNG</span><h2>Design und Ansicht</h2><small className="muted">Gilt für dieses Gerät und wird sofort übernommen.</small><div className="settings-display-row"><b>Design</b><div className="theme-switch" role="group" aria-label="Design wählen"><button type="button" className={visualTheme === 'nick' ? 'theme-choice selected' : 'theme-choice'} onClick={() => setVisualTheme('nick')}>Nick</button><button type="button" className={visualTheme === 'sophia' ? 'theme-choice selected' : 'theme-choice'} onClick={() => setVisualTheme('sophia')}>Sophia</button></div></div><div className="settings-display-row"><b>Ansicht</b><div className="device-switch" role="group" aria-label="Ansicht wählen"><button type="button" className={deviceMode === 'phone' ? 'device-choice selected' : 'device-choice'} aria-label="Handy-Ansicht" title="Handy-Ansicht" onClick={() => setDeviceMode('phone')}><Smartphone size={16}/><span>Handy</span></button><button type="button" className={deviceMode === 'tablet' ? 'device-choice selected' : 'device-choice'} aria-label="Tablet-Ansicht" title="Tablet-Ansicht" onClick={() => setDeviceMode('tablet')}><Tablet size={16}/><span>Tablet</span></button><button type="button" className={deviceMode === 'auto' ? 'device-choice selected auto-choice' : 'device-choice auto-choice'} aria-label="Automatische Ansicht" title="Automatisch" onClick={() => setDeviceMode('auto')}>Auto</button></div></div></div></div><AlexaPanel householdId={household.id}/><form className="panel settings-panel" onSubmit={saveSettings}><div className="setting-block"><span className="eyebrow">BUDGET</span><h2>Wöchentliches Einkaufsbudget</h2><label className="budget-input"><span>€</span><input name="weekly_budget" type="number" min="1" step="1" defaultValue={budget}/></label></div><div className="setting-block"><span className="eyebrow">ESSENSVORLIEBEN</span><h2>Was sollen wir berücksichtigen?</h2><Toggle name="histamine_low_enabled" label="Histaminbewusst planen" description="Möglichst histaminarme Zutaten bevorzugen." checked={settings?.histamine_low_enabled??true}/><Toggle name="tomato_free_enabled" label="Tomatenfrei" description="Auch versteckte Tomatenzutaten in Saucen und Fertigprodukten meiden." checked={settings?.tomato_free_enabled??true}/><Toggle name="cream_free_enabled" label="Ohne Sahne" description="Gerichte standardmäßig ohne Sahne planen." checked={settings?.cream_free_enabled??true}/><Toggle name="vegetable_rich_enabled" label="Gemüsereich" description="Gemüse soll einen großen Teil der Mahlzeiten ausmachen." checked={settings?.vegetable_rich_enabled??true}/></div><div className="setting-block"><span className="eyebrow">PREISE</span><h2>Bio oder normal?</h2><Toggle name="prefer_organic" label="Bio bevorzugen" description="Einkaufsliste, Budget und Rezeptkosten rechnen mit Bio-Preisen (Mittelwert der Supermärkte). Fehlt ein Bio-Preis, zählt der normale – und umgekehrt." checked={settings?.prefer_organic??false}/></div><div className="setting-block"><label>Weitere Hinweise<textarea name="dietary_notes" defaultValue={settings?.dietary_notes??''} placeholder="Weitere Zutaten, die ihr meidet, Vorlieben, Hinweise …"/></label></div><button className="button button-dark">Einstellungen speichern</button></form></section>}
      </div>
      <footer className="footer"><span>BLANKMANN <i>·</i> Fütterungszeiten werden eingehalten</span><span className="app-version">Version {APP_VERSION} <i>·</i> Build {APP_BUILD}</span></footer>
    </main>
  </div>
}

// Drei Punkte für „Mehr“ (eigenes Symbol, ohne zusätzliches Icon aus der Bibliothek).
function MoreDots() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>
}

// Kompakte Zahlenkarte (0.3.56): Wert + Wort, antippen führt zur passenden Seite.
function Stat({label,value,sub,warn=false,onClick}:{label:string;value:string;sub?:string;warn?:boolean;onClick?:()=>void}) {
  return <button type="button" className={'stat-card'+(warn?' warn':'')} onClick={onClick}><span className="stat-label">{label}</span><strong className={warn?'over':undefined}>{value}</strong>{sub&&<small className={warn?'over':undefined}>{sub}</small>}</button>
}

function Toggle({name,label,description,checked}:{name:string;label:string;description:string;checked:boolean}) {
  const [on,setOn] = useState(checked)
  useEffect(()=>setOn(checked),[checked])
  return <label className="toggle-row"><span><b>{label}</b><small>{description}</small></span><input type="checkbox" name={name} checked={on} onChange={e=>setOn(e.target.checked)}/><i className="toggle-switch"/></label>
}

function AuthScreen() {
  const [mode,setMode] = useState<'login'|'signup'>('login')
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [error,setError] = useState('')
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); if(!supabase)return
    const data=new FormData(e.currentTarget); const email=String(data.get('email')); const password=String(data.get('password'))
    setBusy(true);setError('');setMessage('')
    const result=mode==='login'?await supabase.auth.signInWithPassword({email,password}):await supabase.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin,data:{display_name:String(data.get('display_name')||'')}}})
    setBusy(false)
    if(result.error)setError(result.error.message)
    else if(mode==='signup'&&!result.data.session)setMessage('Fast geschafft! Bitte bestätige deine E-Mail-Adresse über den Link in deinem Postfach.')
    else setMessage('Anmeldung erfolgreich.')
  }
  return <div className="auth-layout"><div className="auth-brand"><div className="brand-mark">B.</div><span>BLANKMANN</span><small>FOODPLANNER</small></div><div className="auth-card"><span className="eyebrow">WILLKOMMEN ZUHAUSE</span><h1>{mode==='login'?'Schön, dass du da bist.':'Euer gemeinsamer Start.'}</h1><p>Einfach besser planen. Gemeinsam weniger verschwenden.</p>{error&&<div className="alert error">{error}</div>}{message&&<div className="alert success">{message}</div>}<form className="stack-form" onSubmit={submit}>{mode==='signup'&&<label>Dein Name<input name="display_name" placeholder="Wie dürfen wir dich nennen?"/></label>}<label>E-Mail-Adresse<input name="email" type="email" placeholder="name@beispiel.de" required/></label><label>Passwort<input name="password" type="password" minLength={8} placeholder="Mindestens 8 Zeichen" required/></label><button className="button button-dark button-full" disabled={busy}>{busy?'Einen Moment …':mode==='login'?'Anmelden':'Konto erstellen'} <span>→</span></button></form><div className="auth-switch">{mode==='login'?'Noch kein Konto?':'Schon registriert?'} <button onClick={()=>{setMode(mode==='login'?'signup':'login');setError('');setMessage('')}}>{mode==='login'?'Jetzt registrieren':'Zum Login'}</button></div><small className="privacy-note">Deine Daten bleiben in eurem privaten Haushalt.</small></div><div className="auth-bottom">GUT ESSEN. GUT PLANEN. GUT ZUSAMMENLEBEN.</div></div>
}

function HouseholdSetup({user,onCreated}:{user:User;onCreated:()=>Promise<void>}) {
  const [name,setName]=useState('Blankmann Zuhause')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function create(e:FormEvent) {
    e.preventDefault();if(!supabase)return
    setBusy(true);setError('')
    const profile=await supabase.from('profiles').upsert({id:user.id,display_name:user.user_metadata?.display_name||user.email?.split('@')[0]||'Mitglied'})
    if(profile.error){setBusy(false);setError(profile.error.message);return}
    const home=await supabase.from('households').insert({name,created_by:user.id}).select('id').single()
    if(home.error){setBusy(false);setError(home.error.message);return}
    const member=await supabase.from('household_members').insert({household_id:home.data.id,user_id:user.id,role:'owner'})
    if(member.error){setBusy(false);setError(member.error.message);return}
    const prefs=await supabase.from('household_settings').insert({household_id:home.data.id,weekly_budget:100,currency:'EUR',histamine_low_enabled:true,tomato_free_enabled:true,cream_free_enabled:true,vegetable_rich_enabled:true})
    setBusy(false)
    if(prefs.error){setError(prefs.error.message);return}
    await onCreated()
  }
  return <div className="auth-layout"><div className="auth-brand"><div className="brand-mark">B.</div><span>BLANKMANN</span><small>FOODPLANNER</small></div><div className="auth-card"><span className="eyebrow">EUER ZUHAUSE</span><h1>Für wen planen wir?</h1><p>Erstelle euren gemeinsamen Haushalt. Danach kannst du Sophia einladen.</p>{error&&<div className="alert error">{error}</div>}<form className="stack-form" onSubmit={create}><label>Name eures Haushalts<input value={name} onChange={e=>setName(e.target.value)} required/></label><button className="button button-dark button-full" disabled={busy}>{busy?'Haushalt wird erstellt …':'Haushalt einrichten →'}</button></form><div className="privacy-note">Angemeldet als {user.email}</div></div><div className="auth-bottom">GUT ESSEN. GUT PLANEN. GUT ZUSAMMENLEBEN.</div></div>
}

function SetupScreen() {
  const hasUrl = Boolean(import.meta.env.VITE_SUPABASE_URL)
  const hasKey = Boolean(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)
  return <div className="loading-screen"><div className="brand-mark">B.</div><h1>BLANKMANN</h1><p>Die Verbindung zur Datenbank fehlt noch.</p><div className="setup-instructions">Build-Diagnose (es werden keine Schlüssel angezeigt):<br /><code>VITE_SUPABASE_URL</code>: {hasUrl ? 'vorhanden' : 'FEHLT'}<br /><code>VITE_SUPABASE_PUBLISHABLE_KEY</code>: {hasKey ? 'vorhanden' : 'FEHLT'}<br /><br />Wenn eine Variable fehlt, kommt sie nicht im Vite-Build an. Bitte die Build-Variablen im richtigen Cloudflare-Worker-Projekt prüfen und anschließend neu deployen.</div></div>
}
