import React, { useEffect } from "react";
import { Routes, Route, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./lib/AuthContext";
import { takeAfterLogin } from "./lib/afterLogin";
// Capture le "beforeinstallprompt" dès que possible (voir le fichier) : l'import seul suffit.
import "./lib/installPrompt";
import { colors, fonts } from "./lib/theme";
import { AuthProvider } from "./lib/AuthContext";
import { CategoriesProvider } from "./lib/CategoriesContext";
import Feed from "./pages/Feed.jsx";
import EventDetail from "./pages/EventDetail.jsx";
import EventPoster from "./pages/EventPoster.jsx";
import InstallApp from "./pages/InstallApp.jsx";
import Register from "./pages/Register.jsx";
import Chat from "./pages/Chat.jsx";
import Admin from "./pages/Admin.jsx";
import CreateEvent from "./pages/CreateEvent.jsx";
import EditEvent from "./pages/EditEvent.jsx";
import ProposeEvent from "./pages/ProposeEvent.jsx";
import Join from "./pages/Join.jsx";
import Login from "./pages/Login.jsx";
import Account from "./pages/Account.jsx";
import Friends from "./pages/Friends.jsx";
import Venues from "./pages/Venues.jsx";
import Community from "./pages/Community.jsx";
import Help from "./pages/Help.jsx";
import Ticket from "./pages/Ticket.jsx";
import MyTickets from "./pages/MyTickets.jsx";
import Crew from "./pages/Crew.jsx";
import VenueSpace from "./pages/VenueSpace.jsx";
import ClientSpace from "./pages/ClientSpace.jsx";
import RateEvent from "./pages/RateEvent.jsx";
import EventPhotos from "./pages/EventPhotos.jsx";
import TableJoin from "./pages/TableJoin.jsx";
import TableCard from "./pages/TableCard.jsx";
import Updates from "./pages/Updates.jsx";
import AperoLatteria from "./pages/AperoLatteria.jsx";
import Voucher from "./pages/Voucher.jsx";
import Privacy from "./pages/Privacy.jsx";
import Conditions from "./pages/Conditions.jsx";
import VenueTerms from "./pages/VenueTerms.jsx";
import Communities from "./pages/Communities.jsx";
import CommunityJoin from "./pages/CommunityJoin.jsx";
import GiftBuy from "./pages/GiftBuy.jsx";
import GiftCard from "./pages/GiftCard.jsx";
import Soirees from "./pages/Soirees.jsx";
import BroadcastBanner from "./components/BroadcastBanner.jsx";
import NotifyBanner from "./components/NotifyBanner.jsx";
import BottomNav, { NAV_HEIGHT, useBottomNavVisible } from "./components/BottomNav.jsx";
import { useIsDesktop } from "./lib/useIsDesktop";
// Après la connexion par lien magique, renvoie vers la page mémorisée (ex. un événement)
function AfterLoginRedirect() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (!user) return;
    const path = takeAfterLogin();
    if (path && location.pathname + location.search !== path) navigate(path, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  return null;
}

// Laisse la place à la barre de navigation du bas pour que rien ne soit caché dessous
function PageSpace() {
  const visible = useBottomNavVisible();
  return visible ? <div style={{ height: `calc(${NAV_HEIGHT}px + env(safe-area-inset-bottom))` }} /> : null;
}

// L'admin s'affiche en pleine largeur sur ordinateur ; le reste de l'app garde son format téléphone
function Frame({ children }) {
  const { pathname } = useLocation();
  const desktop = useIsDesktop();
  const wide = (desktop && pathname === "/admin") || /\/qr-table$/.test(pathname);
  return (
    <div
      style={{
        minHeight: "100vh",
        background: colors.bg,
        color: colors.ink,
        fontFamily: fonts.body,
        maxWidth: wide ? "none" : 480,
        margin: "0 auto"
      }}
    >
      {children}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <CategoriesProvider>
      <Frame>
        <AfterLoginRedirect />
        <BroadcastBanner />
        <NotifyBanner />
        <Routes>
          <Route path="/" element={<Feed />} />
          <Route path="/event/:id" element={<EventDetail />} />
          <Route path="/event/:id/register" element={<Register />} />
          <Route path="/event/:id/chat" element={<Chat />} />
          <Route path="/event/:id/affichette" element={<EventPoster />} />
          <Route path="/event/:id/qr-table" element={<TableCard />} />
          <Route path="/photos/:id" element={<EventPhotos />} />
          <Route path="/bienvenue/:id" element={<TableJoin />} />
          <Route path="/app" element={<InstallApp />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/admin/create-event" element={<CreateEvent />} />
          <Route path="/admin/edit-event/:id" element={<EditEvent />} />
          <Route path="/propose-event" element={<ProposeEvent />} />
          <Route path="/join" element={<Join />} />
          <Route path="/login" element={<Login />} />
          <Route path="/account" element={<Account />} />
          <Route path="/friends" element={<Friends />} />
          <Route path="/venues" element={<Venues />} />
          <Route path="/community" element={<Community />} />
          <Route path="/help" element={<Help />} />
          <Route path="/ticket/:id" element={<Ticket />} />
          <Route path="/tickets" element={<MyTickets />} />
          <Route path="/crew" element={<Crew />} />
          <Route path="/lieu/:token" element={<VenueSpace />} />
          <Route path="/commanditaire/:token" element={<ClientSpace />} />
          <Route path="/note/:regId" element={<RateEvent />} />
          <Route path="/apero-latteria" element={<AperoLatteria />} />
          <Route path="/voucher/:id" element={<Voucher />} />
          <Route path="/nouveautes" element={<Updates />} />
          <Route path="/confidentialite" element={<Privacy />} />
          <Route path="/conditions" element={<Conditions />} />
          <Route path="/conditions-lieux" element={<VenueTerms />} />
          <Route path="/communities" element={<Communities />} />
          <Route path="/c/:code" element={<CommunityJoin />} />
          <Route path="/cadeau" element={<GiftBuy />} />
          <Route path="/cadeau/:id" element={<GiftCard />} />
          <Route path="/soirees" element={<Soirees />} />
          <Route path="/dopolavoro" element={<Soirees series="dopolavoro" />} />
      </Routes>
        <PageSpace />
        <BottomNav />
      </Frame>
      </CategoriesProvider>
    </AuthProvider>
  );
}
