import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import * as Sentry from '@sentry/react'
import { isMapTileRequest } from './utils/mapTileRequests'
import posthog from 'posthog-js'
import { PostHogProvider } from 'posthog-js/react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'

// Old tool URLs redirect with their shareable state intact (/systems → /inmotion).
function RedirectKeepingQuery({ to }) {
  const { search, hash } = useLocation()
  return <Navigate to={`${to}${search}${hash}`} replace />
}
import App from './App.jsx'
import { brand, onBrandHost } from './lib/brand.js'
import ExploreApp from './explore/ExploreApp.jsx'
import whalesConfig from './explore/configs/whales.js'
import sharksConfig from './explore/configs/sharks.js'
import butterfliesConfig from './explore/configs/butterflies.js'
import tigersConfig from './explore/configs/tigers.js'
import lionsConfig from './explore/configs/lions.js'
import dolphinsConfig from './explore/configs/dolphins.js'
import elephantsConfig from './explore/configs/elephants.js'
import bearsConfig from './explore/configs/bears.js'
import monkeysConfig from './explore/configs/monkeys.js'
import hipposConfig from './explore/configs/hippos.js'
import wolvesConfig from './explore/configs/wolves.js'
import condorsConfig from './explore/configs/condors.js'
import slothsConfig from './explore/configs/sloths.js'
import fungiConfig from './explore/configs/fungi.js'
import birdsConfig from './explore/configs/birds.js'
import SpeciesDetailPage from './species/SpeciesDetailPage.jsx'
// Account pages load only when an /account URL is opened (one shared chunk).
const lazyAccount = (name) => lazy(() => import('./accounts/AccountPages.jsx').then((m) => ({ default: m[name] })))
const SignInPage = lazyAccount('SignInPage'), SignUpPage = lazyAccount('SignUpPage'), ForgotPage = lazyAccount('ForgotPage'),
  ResetPage = lazyAccount('ResetPage'), InvitePage = lazyAccount('InvitePage'), VerifiedPage = lazyAccount('VerifiedPage'), AccountPage = lazyAccount('AccountPage'), DeletedPage = lazyAccount('DeletedPage'), ContactPage = lazyAccount('ContactPage'), DeleteLinkPage = lazyAccount('DeleteLinkPage')
const AdminUsersPage = lazy(() => import('./accounts/AdminUsersPage.jsx'))
const lazyLegal = (name) => lazy(() => import('./accounts/LegalPages.jsx').then((m) => ({ default: m[name] })))
const PrivacyPage = lazyLegal('PrivacyPage'), TermsPage = lazyLegal('TermsPage')
import LiveGlobe from './live/LiveGlobe.jsx'
import LiveLocal from './live/LiveLocal.jsx'
import ForestMonitor from './forestmonitor/ForestMonitor.jsx'
import FireApp from './fire/FireApp.jsx'
import QuakesApp from './quakes/QuakesApp.jsx'
import HpaDocksApp from './hpa/HpaDocksApp.jsx'
import DockReview from './hpa/DockReview.jsx'
import PermitsApp from './permits/PermitsApp.jsx'
import PermitsSourcePage from './permits/PermitsSourcePage.jsx'
import PermitsReport from './permits/PermitsReport.jsx'
import PermitsDashboard from './permits/PermitsDashboard.jsx'
import PermitsGlossary from './permits/PermitsGlossary.jsx'
import CarbonApp from './carbon/CarbonApp.jsx'
import SpeciesOfConcernApp from './speciesOfConcern/SpeciesOfConcernApp.jsx'
import SpillsApp from './spills/SpillsApp.jsx'
// The /spills report: its own lazy chunk (Observable Plot + d3-sankey load only on this route).
const SpillsReport = lazy(() => import('./spills/SpillsReport.jsx'))
const ShorelineReport = lazy(() => import('./shoreline/ShorelineReport.jsx'))
const StoryPage = lazy(() => import('./stories/StoryPage.jsx'))
const StoriesIndex = lazy(() => import('./stories/StoriesIndex.jsx'))
import RisksApp from './risks/RisksApp.jsx'
import SpillriskApp from './spillrisk/SpillriskApp.jsx'
import LandValueReport from './risks/LandValueReport.jsx'
import ShorelineApp from './shoreline/ShorelineApp.jsx'
import BirdsongApp from './birdsong/BirdsongApp.jsx'
import HappyWhaleApp from './happywhale/HappyWhaleApp.jsx'
import ShipTrafficApp from './shiptraffic/ShipTrafficApp.jsx'
import WhaleWatchApp from './whalewatch/WhaleWatchApp.jsx'
import ShipsApp from './ships/ShipsApp.jsx'
import SourceRecordPage from './ships/SourceRecordPage.jsx'
import PermitPage from './ships/PermitPage.jsx'
import ShipsChangelogPage from './ships/ChangelogPage.jsx'
import ShipsIntakePage from './ships/IntakePage.jsx'
import ScrubberReport from './ships/ScrubberReport.jsx'
import GeneralReport from './ships/GeneralReport.jsx'
import BunkeringReport from './ships/BunkeringReport.jsx'
import OilTransfersReport from './ships/OilTransfersReport.jsx'
import SystemsApp from './systems/SystemsApp.jsx'
const JoshPage = lazy(() => import('./josh/JoshPage.jsx'))
// VR, dome and test-hub views (src/globe): one lazy chunk, so three.js loads only on these routes.
const GlobePage = lazy(() => import('./globe/GlobePage.jsx'))
import './index.css'
import { onPrivatePage, posthogBeforeSend, sentryBeforeSend } from './accounts/privacy.js'
import { ACCOUNTS_LIVE } from './accounts/live.js'
import AccountAvatar from './components/AccountAvatar.jsx'

// Sentry: only initialize in production builds AND when a DSN is configured.
// Dev still gets noisy errors in the console; prod gets structured capture +
// session replay on errors. Set VITE_SENTRY_DSN in Vercel to enable.
const sentryDsn = import.meta.env.VITE_SENTRY_DSN
if (sentryDsn && import.meta.env.PROD) {
  Sentry.init({
    dsn: sentryDsn,
    environment: import.meta.env.MODE,
    tracesSampleRate: 0.1,
    beforeSend: sentryBeforeSend, // one-time tokens out of URLs + breadcrumbs
    replaysSessionSampleRate: 0,        // no idle session replays
    replaysOnErrorSampleRate: 1.0,      // capture replay only when an error fires
    integrations: [
      // Skip spans for map tiles. A map pageload fetches dozens of them in
      // parallel, which Sentry's "N+1 API Call" detector reads as a fixable
      // query pattern (it isn't — see src/utils/mapTileRequests.js) while
      // burying the handful of spans that describe real app work.
      Sentry.browserTracingIntegration({
        shouldCreateSpanForRequest: (url) => !isMapTileRequest(url),
      }),
      // No replays from account / admin pages (names, emails); see src/accounts/privacy.js.
      Sentry.replayIntegration({ maskAllText: false, blockAllMedia: false, beforeErrorSampling: () => !onPrivatePage() }),
    ],
    // Browser extensions (MetaMask etc.) inject scripts into every page and
    // their internal errors land in our global handlers. Drop any event whose
    // stack originates inside an extension — none of it is our code.
    denyUrls: [
      /^chrome-extension:\/\//,
      /^moz-extension:\/\//,
      /^safari-(web-)?extension:\/\//,
      // Scripts Facebook's in-app browser injects into the page (its own logging).
      // Matches only errors thrown there; our errors in that browser still report.
      /^iabjs:\/\//,
    ],
    // Drop low-signal noise (browser extensions, third-party script errors).
    ignoreErrors: [
      'ResizeObserver loop limit exceeded',
      'ResizeObserver loop completed with undelivered notifications',
      'Non-Error promise rejection captured',
      // Mapbox's tile worker throws this (uncaught) when an external vector tile
      // comes back truncated/unparseable — e.g. the heavy Esri vessel-traffic
      // tiles on /shiptraffic. It's non-fatal (one tile fails to render, the map
      // keeps working) and can't be caught via map.on('error'), so filter it
      // here. Revisit if real-user sessions (not headless crawlers) report it.
      /Unimplemented type: \d+/,
      // Mapbox teardown race: a vector tile (the satellite-streets basemap's own
      // tiles) finishes loading in the worker after the map/style was destroyed
      // — navigation or a style swap — so map.style is null when _tileLoaded
      // pokes it. Surfaces as "...style.imageManager" / "...style.listImages"
      // undefined. Benign (the map is going away) and uncatchable via
      // map.on('error'); the property names are stable across minification.
      /imageManager/,
      /listImages/,
      // Map components probe WebGL2 support and render a fallback before ever
      // constructing a mapbox Map, so this constructor throw should no longer
      // happen. Keep the filter as a backstop: the probe can pass while
      // mapbox's own context creation still fails (context-count limits, GPU
      // resets), and those events are ~all headless crawlers (Googlebot's UA:
      // "Linux; Android 10; K"), not real users.
      'Failed to initialize WebGL',
    ],
  })
  // Expose the SDK on window for prod smoke-testing from devtools console
  // (window.Sentry.captureMessage("…"), captureException(new Error(…)), etc.).
  // Only the public API surface — nothing secret here.
  window.Sentry = Sentry
}

const phKey = import.meta.env.VITE_POSTHOG_KEY
if (phKey) {
  posthog.init(phKey, {
    // Same-origin reverse proxy (vercel.json /eapipe rewrites; vite.config.js
    // in dev) so ad blockers don't drop events sent straight to posthog.com.
    // Deliberately not named /ingest or /posthog — blocklists match those.
    api_host: import.meta.env.VITE_POSTHOG_HOST || '/eapipe',
    ui_host: 'https://us.posthog.com',
    person_profiles: 'identified_only',
    capture_pageview: true,
    autocapture: true,
    // Account / admin pages: pageviews only (no clicks, text or recordings); tokens out of every URL.
    before_send: posthogBeforeSend,
  })
}

// Partner hosts (lib/brand.js): "/" opens the brand's home tool, or earthatlas.org when it has none.
if (onBrandHost && window.location.pathname === '/') window.location.replace(brand?.home ? brand.home + window.location.search : 'https://earthatlas.org/')

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <PostHogProvider client={posthog}>
      <BrowserRouter>
        {/* Signed-in avatar + account menu, top right on every page (components/AccountAvatar.jsx) */}
        <AccountAvatar />
        <Routes>
          <Route path="/whales" element={<ExploreApp config={whalesConfig} />} />
          <Route path="/sharks" element={<ExploreApp config={sharksConfig} />} />
          <Route path="/butterflies" element={<ExploreApp config={butterfliesConfig} />} />
          <Route path="/tigers" element={<ExploreApp config={tigersConfig} />} />
          <Route path="/lions" element={<ExploreApp config={lionsConfig} />} />
          <Route path="/dolphins" element={<ExploreApp config={dolphinsConfig} />} />
          <Route path="/elephants" element={<ExploreApp config={elephantsConfig} />} />
          <Route path="/bears" element={<ExploreApp config={bearsConfig} />} />
          <Route path="/monkeys" element={<ExploreApp config={monkeysConfig} />} />
          <Route path="/hippos" element={<ExploreApp config={hipposConfig} />} />
          <Route path="/wolves" element={<ExploreApp config={wolvesConfig} />} />
          <Route path="/condors" element={<ExploreApp config={condorsConfig} />} />
          <Route path="/sloths" element={<ExploreApp config={slothsConfig} />} />
          <Route path="/fungi" element={<ExploreApp config={fungiConfig} />} />
          <Route path="/birds" element={<ExploreApp config={birdsConfig} />} />
          <Route path="/species/:taxonId" element={<SpeciesDetailPage />} />
          <Route path="/live" element={<LiveGlobe />} />
          <Route path="/live-local" element={<LiveLocal />} />
          <Route path="/forestmonitor" element={<ForestMonitor />} />
          <Route path="/fire" element={<FireApp />} />
          <Route path="/quakes" element={<QuakesApp />} />
          <Route path="/sanjuan-docks" element={<HpaDocksApp />} />
          {import.meta.env.DEV && <Route path="/sanjuan-docks/review" element={<DockReview />} />}
          <Route path="/permits" element={<PermitsApp />} />
          <Route path="/permits/source/:key" element={<PermitsSourcePage />} />
          <Route path="/permits/report/:id" element={<PermitsReport />} />
          <Route path="/permits/dashboard" element={<PermitsDashboard />} />
          <Route path="/permits/glossary" element={<PermitsGlossary />} />
          <Route path="/carbon" element={<CarbonApp />} />
          <Route path="/species-of-concern" element={<SpeciesOfConcernApp />} />
          <Route path="/spills" element={<SpillsApp />} />
          <Route path="/spills/reports" element={<Suspense fallback={null}><SpillsReport /></Suspense>} />
          <Route path="/risks" element={<RisksApp />} />
          <Route path="/spillrisk" element={<SpillriskApp key="spillrisk" />} />
          <Route path="/paclink" element={<SpillriskApp key="paclink" only="pacific-link" />} />
          <Route path="/risks/reports/land-value" element={<LandValueReport />} />
          <Route path="/shoreline" element={<ShorelineApp />} />
          <Route path="/friends-staging" element={<ShorelineApp key="friends-staging" site="friends-staging" staging />} />
          <Route path="/shoreline/reports" element={<Suspense fallback={null}><ShorelineReport /></Suspense>} />
          <Route path="/birdsong" element={<BirdsongApp />} />
          <Route path="/happywhale" element={<HappyWhaleApp />} />
          <Route path="/shiptraffic" element={<ShipTrafficApp />} />
          <Route path="/whalewatch" element={<WhaleWatchApp />} />
          <Route path="/ships" element={<ShipsApp />} />
          <Route path="/ships/source/:id" element={<SourceRecordPage />} />
          <Route path="/ships/permit/:id" element={<PermitPage />} />
          <Route path="/ships/changelog" element={<ShipsChangelogPage />} />
          <Route path="/ships/intake" element={<ShipsIntakePage />} />
          <Route path="/ships/reports" element={<GeneralReport />} />
          <Route path="/ships/reports/scrubbers" element={<ScrubberReport />} />
          <Route path="/ships/reports/bunkering" element={<BunkeringReport />} />
          <Route path="/ships/reports/oil-transfers" element={<OilTransfersReport />} />
          <Route path="/ships/reports/scrubbers/:edition" element={<ScrubberReport />} />
          <Route path="/inmotion" element={<SystemsApp />} />
          <Route path="/josh" element={<Suspense fallback={null}><JoshPage /></Suspense>} />
          <Route path="/systems" element={<RedirectKeepingQuery to="/inmotion" />} />
          {/* Accounts, admin, contact and legal pages: routed only once accounts launch (src/accounts/live.js). */}
          {ACCOUNTS_LIVE && (<>
          <Route path="/privacy" element={<Suspense fallback={null}><PrivacyPage /></Suspense>} />
          <Route path="/terms" element={<Suspense fallback={null}><TermsPage /></Suspense>} />
          <Route path="/contact" element={<Suspense fallback={null}><ContactPage /></Suspense>} />
          <Route path="/admin/users" element={<Suspense fallback={null}><AdminUsersPage /></Suspense>} />
          <Route path="/admin/users/:id" element={<Suspense fallback={null}><AdminUsersPage /></Suspense>} />
          <Route path="/account" element={<Suspense fallback={null}><AccountPage /></Suspense>} />
          <Route path="/account/signin" element={<Suspense fallback={null}><SignInPage /></Suspense>} />
          <Route path="/account/signup" element={<Suspense fallback={null}><SignUpPage /></Suspense>} />
          <Route path="/account/forgot" element={<Suspense fallback={null}><ForgotPage /></Suspense>} />
          <Route path="/account/reset" element={<Suspense fallback={null}><ResetPage /></Suspense>} />
          <Route path="/account/invite" element={<Suspense fallback={null}><InvitePage /></Suspense>} />
          <Route path="/account/verified" element={<Suspense fallback={null}><VerifiedPage /></Suspense>} />
          <Route path="/account/deleted" element={<Suspense fallback={null}><DeletedPage /></Suspense>} />
          <Route path="/account/delete-link" element={<Suspense fallback={null}><DeleteLinkPage /></Suspense>} />
          </>)}
          {/* Stories (src/stories): /<subsite>/stories/<slug>; content in content/ */}
          <Route path="/:subsite/stories" element={<Suspense fallback={null}><StoriesIndex /></Suspense>} />
          <Route path="/:subsite/stories/:slug" element={<Suspense fallback={null}><StoryPage /></Suspense>} />
          {/* Globe viewer (src/globe): /<subsite>/vr, /dome and the unlisted test hub /lab */}
          <Route path="/:subsite/vr" element={<Suspense fallback={null}><GlobePage output="vr" /></Suspense>} />
          <Route path="/:subsite/dome" element={<Suspense fallback={null}><GlobePage output="dome" /></Suspense>} />
          <Route path="/:subsite/lab" element={<Suspense fallback={null}><GlobePage output="lab" /></Suspense>} />
          <Route path="/*" element={<App />} />
        </Routes>
      </BrowserRouter>
    </PostHogProvider>
  </React.StrictMode>,
)
