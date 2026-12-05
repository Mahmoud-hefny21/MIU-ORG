import { lazy, Suspense, useEffect } from 'react';
import { Booking, CustomerHome, customerServicesLink, customerServicesPath, Services, Tickets } from './Customer.jsx';
import Operations from './Operations.jsx';
import Admin from './Admin.jsx';
import Advising from './Advising.jsx';
import Help from './Help.jsx';
import { Profile } from './Profile.jsx';
import { SignIn } from './Welcome.jsx';
import { ErrorScreen, LoadingScreen, useData } from './components.jsx';

const AdmissionsOffice = lazy(() => import('./AdmissionsOffice.jsx'));
const AdmissionsTeam = lazy(() => import('./AdmissionsTeam.jsx'));

const staffPages = {
  outside: ['arrivals'],
  inside_007: ['handoff'],
  inside_oob: ['handoff'],
  registrar: ['queues', 'handoff'],
  advising_staff: ['queues'],
  finance_staff: ['queues'],
  admin: ['overview', 'accounts', 'bookings', 'queues', 'arrivals', 'handoff', 'reports', 'controls'],
};

const usherRoles = ['outside', 'inside_007', 'inside_oob'];

export function homeFor(role) {
  if (role === 'admissions_office') return '/admissions';
  if (usherRoles.includes(role)) return '/home';
  return Object.hasOwn(staffPages, role) ? '/staff/' + staffPages[role][0] : '/home';
}

export function readRoute(path) {
  const segments = path.replace(/^\/|\/$/g, '').split('/');
  const [area, detail, action] = segments;
  if (!area) return { area: 'welcome' };
  if (['home', 'help', 'profile', 'admissions'].includes(area) && segments.length === 1) return { area };
  if (area === 'sign-in' && segments.length <= 2 && (!detail || ['applicant', 'student', 'staff'].includes(detail))) {
    return { area, detail };
  }
  if (area === 'services' && (segments.length <= 2 || (segments.length === 3 && detail && action === 'book'))) {
    return { area, detail, showBooking: action === 'book' };
  }
  if (['tickets', 'staff'].includes(area) && segments.length <= 2) return { area, detail };
  return { area: 'unknown' };
}

function Redirect({ to }) {
  useEffect(() => { window.location.replace(to); }, [to]);
  return <LoadingScreen label="Loading your page…" />;
}

function ServicePage({ id, showBooking, workspaceRole }) {
  const { data, error, reload } = useData(customerServicesPath(workspaceRole));
  const service = data?.find(item => item.id === id);
  if (service?.id === 'advising') return <Advising service={service} showBooking={showBooking} workspaceRole={workspaceRole} />;
  if (service) return <Booking service={service} showBooking={showBooking} workspaceRole={workspaceRole} />;
  return <div className="workspace">
    {!data && !error && <LoadingScreen label="Loading your page…" />}
    {(error || data) && (
      <ErrorScreen
        compact
        variant={error ? 'offline' : 'not_found'}
        title={error ? 'Could not load service' : 'Service unavailable'}
        message={error || 'This service is not available for this account.'}
        actionLabel={error ? 'Try again' : undefined}
        onAction={error ? reload : undefined}
        secondaryLabel="All services"
        secondaryHref={customerServicesLink(workspaceRole)}
      />
    )}
  </div>;
}

function signedIn(user) {
  window.location.replace(homeFor(user.role));
}

export function Page({ route, user, config, theme }) {
  const { area, detail } = route;
  if (area === 'help') return <Help home={user ? homeFor(user.role) : '/'} />;
  if (!user) {
    if (['welcome', 'sign-in'].includes(area)) return <SignIn config={config} theme={theme} onLogin={signedIn} />;
    return <Redirect to={area === 'staff' ? '/sign-in/staff' : '/sign-in'} />;
  }
  const home = homeFor(user.role);
  if (['welcome', 'sign-in'].includes(area)) return <Redirect to={home} />;
  if (area === 'admissions') {
    const Workspace = ['admissions_office', 'admin'].includes(user.role) ? AdmissionsOffice :
      user.role === 'student' ? AdmissionsTeam : null;
    if (Workspace) return <Suspense fallback={<LoadingScreen label="Loading your page…" />}><Workspace user={user} /></Suspense>;
  }
  const staff = staffPages[user.role];
  const customerAccess = !staff || usherRoles.includes(user.role);
  if (user.role === 'admin' && area === 'staff' && ['student', 'applicant'].includes(detail)) {
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'tickets') return <Tickets focused={params.get('ticket')} workspaceRole={detail} />;
    const service = params.get('service');
    if (service) return <ServicePage id={service} workspaceRole={detail} />;
    if (params.get('view') === 'services') return <Services workspaceRole={detail} />;
    return <CustomerHome campusImage={config?.campusImage} workspaceRole={detail} />;
  }
  if (staff && area === 'staff' && staff.includes(detail)) {
    return user.role === 'admin' ? <Admin user={user} view={detail} /> : <Operations user={user} view={detail} />;
  }
  if (customerAccess && area === 'home') return <CustomerHome campusImage={config?.campusImage} />;
  if (customerAccess && area === 'profile') return <Profile user={user} campusImage={config?.campusImage} />;
  if (customerAccess && area === 'services') {
    return detail ? <ServicePage id={detail} showBooking={route.showBooking} /> : <Services user={user} />;
  }
  if (customerAccess && area === 'tickets') return <Tickets focused={detail} />;
  return <Redirect to={home} />;
}
