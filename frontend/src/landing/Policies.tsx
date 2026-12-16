import { Link } from 'react-router-dom';
import './homepage.css';

export function PolicyPage({ kind }: { kind: 'privacy' | 'terms' }) {
  const privacy = kind === 'privacy';
  return <div className="foodguard-home policy-page">
    <header className="policy-header"><Link to="/" className="policy-brand">FoodGuard<span>.</span></Link><Link to="/">Back to home</Link></header>
    <main className="policy-content">
      <p className="home-kicker">FOODGUARD</p>
      <h1>{privacy ? 'Privacy policy' : 'Terms of use'}</h1>
      {privacy ? <>
        <section><h2>Account information</h2><p>FoodGuard uses your account details, including your email, role, name, phone number and service location, to support your account and participation. You can sign in with a password or Google. FoodGuard uses session cookies and access tokens to authenticate requests.</p></section>
        <section><h2>Donations and deliveries</h2><p>FoodGuard records donation details, requests, delivery status and related activity. Donation details can include food descriptions, allergens, storage history, declared use-by times, pickup addresses and optional photos. Authorized participants and administrators can access information needed for their roles.</p></section>
        <section><h2>Location and contact sharing</h2><p>FoodGuard uses saved service and pickup locations to match nearby participants. Precise pickup and destination details are restricted to authorized delivery participants. Volunteers can choose to share their location during an active delivery; browser location permission is also required. Location updates are recorded for the delivery.</p><p>Phone sharing is off by default. You can consent in Settings to share your number with authorized participants during active deliveries and withdraw that consent. Call and WhatsApp links open external services.</p></section>
        <section><h2>Notifications and service providers</h2><p>FoodGuard maintains an in-app notification inbox and uses Socket.IO for live updates. If you enable browser notifications, Firebase Cloud Messaging provides push delivery and FoodGuard registers a device token for your account. You can disable notifications in Settings or your browser. Google sign-in, map tiles, image hosting and Firebase may process information needed to provide their services.</p></section>
        <section><h2>Monitoring information</h2><p>FoodGuard records delivery device assignments, monitoring readings and alerts where available. Live IoT telemetry integration is planned; the public previews are illustrative.</p></section>
      </> : <>
        <section><h2>Using FoodGuard</h2><p>FoodGuard connects donors, orphanages and volunteers around surplus food. Use your own account, provide accurate information and keep your sign-in credentials secure. Access to actions and delivery details depends on your role and account eligibility.</p></section>
        <section><h2>Food donations</h2><p>Donors provide food descriptions, quantities, allergens, storage history, pickup details and declared use-by times. Recipients and volunteers should review the information and inspect food and packaging at handover. A countdown or declared use-by time does not establish food safety.</p><p>Reservations and delivery actions are subject to availability, capacity, expiry and the current delivery state. A recipient may record a rejection when appropriate.</p></section>
        <section><h2>Delivery and contact</h2><p>Use shared phone numbers only to coordinate the delivery. Phone sharing requires the participant’s consent, which can be changed in Settings. Calls, WhatsApp and navigation links open external services and are subject to those services’ terms.</p></section>
        <section><h2>Location and notifications</h2><p>Nearby matching uses saved locations. Volunteers choose whether to share their location during an active delivery. Push notifications require browser permission and device registration; delivery depends on browser and service availability. Check FoodGuard for current information.</p></section>
        <section><h2>Monitoring and handover</h2><p>Delivery actions can require an enabled paired device and applicable monitoring conditions. Live IoT telemetry integration is planned. Monitoring and alerts do not guarantee food safety or replace inspection and judgment.</p></section>
      </>}
    </main>
    <footer className="policy-footer"><Link to="/">FoodGuard home</Link><nav aria-label="Policy links"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></nav></footer>
  </div>;
}
