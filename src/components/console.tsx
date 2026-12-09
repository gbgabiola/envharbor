import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  Anchor,
  ArrowLeftRight,
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Folder,
  FolderPlus,
  GripVertical,
  Layers,
  LockKeyhole,
  LogOut,
  Menu,
  Moon,
  Pencil,
  Plus,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { useTheme } from './theme-provider';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { Empty } from './empty';
import { Variables } from './variables';
import { EnvironmentOrganizer } from './environment-organizer';
import { ProjectLibrary } from './project-library';
import { PassphraseSettings } from './passphrase-settings';
import { ServiceOrganizer } from './service-organizer';
import { ProjectOrganizer } from './project-organizer';
import { BackupReminder } from './backup-reminder';
import {
  lastWorkspace,
  openWorkspace,
  rememberWorkspace,
  validateWorkspace,
} from '../lib/workspace';
import { Backups } from './backups';
import { EnvironmentComparison } from './environment-comparison';
import { vaultMemory } from '../lib/vault-memory';
import { repository } from '../lib/repository';
import { encryptVariables } from '../lib/crypto';
import { demoMode, signOut } from '../lib/backend';
import type { VaultState, Environment, Project, Service } from '../lib/models';
type EntityTable = 'projects' | 'services' | 'environments';
type EntityDialog = { table: EntityTable; parentId: string; id?: string; name?: string };
export function Console({
  state,
  vaultKey,
  epoch,
  reload,
}: {
  state: VaultState;
  vaultKey: CryptoKey;
  epoch: number;
  reload: () => Promise<void>;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [initial] = useState(() => lastWorkspace(state));
  const [projectId, setProjectId] = useState(initial?.projectId ?? '');
  const [serviceId, setServiceId] = useState(initial?.serviceId ?? '');
  const [environmentId, setEnvironmentId] = useState(initial?.environmentId ?? '');
  const [organizingProjects, setOrganizingProjects] = useState<Project[] | null>(null);
  const [organizingServices, setOrganizingServices] = useState<{
    projectId: string;
    projectName: string;
    services: Service[];
  } | null>(null);
  const [mobileNav, setMobileNav] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [organizing, setOrganizing] = useState<{
    environments: Environment[];
    environment: Environment;
    serviceName: string;
  } | null>(null);
  const [entity, setEntity] = useState<EntityDialog | null>(null);
  const [deleteEntity, setDeleteEntity] = useState<{
    table: EntityTable;
    id: string;
    name: string;
  } | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { theme, setTheme } = useTheme();
  const selection = validateWorkspace(state, { projectId, serviceId, environmentId });
  const project = state.projects.find((p) => p.id === selection?.projectId);
  const services = state.services.filter((s) => s.project_id === project?.id);
  const service = services.find((s) => s.id === selection?.serviceId);
  const environments = state.environments.filter((e) => e.service_id === service?.id);
  const environment = environments.find((e) => e.id === selection?.environmentId);
  useEffect(() => {
    if (!busy) rememberWorkspace(state, { projectId, serviceId, environmentId });
  }, [state, projectId, serviceId, environmentId, busy]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timeout);
  }, [notice]);
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      vaultMemory.assert(vaultKey, epoch);
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to complete the operation.');
    } finally {
      setBusy(false);
    }
  }
  function chooseService(nextProject: string, nextService?: string) {
    const next = openWorkspace(state, nextProject, nextService);
    if (!next) return;
    setProjectId(next.projectId);
    setServiceId(next.serviceId);
    setEnvironmentId(next.environmentId);
    setMobileNav(false);
  }
  async function saveEntity(name: string) {
    if (!entity) return;
    await run(async () => {
      if (entity.id) await repository.rename(entity.table, entity.id, name);
      else if (entity.table === 'projects') {
        const id = crypto.randomUUID();
        await repository.addProject(id, state.profile!.id, name);
        setProjectId(id);
        setServiceId('');
        setEnvironmentId('');
      } else if (entity.table === 'services') {
        const id = crypto.randomUUID();
        await repository.addService(id, entity.parentId, name);
        setServiceId(id);
        setEnvironmentId('');
      } else {
        const id = crypto.randomUUID(),
          payload = await encryptVariables(vaultKey, state.profile!.id, id, []);
        vaultMemory.assert(vaultKey, epoch);
        await repository.addEnvironments([{ id, service_id: entity.parentId, name, payload }]);
        setEnvironmentId(id);
      }
      setEntity(null);
      await reload();
      if (!entity.id) navigate('/');
      setNotice('Saved successfully.');
    });
  }
  async function addDefaults() {
    if (!service) return;
    await run(async () => {
      const existing = new Set(environments.map((e) => e.name.toLowerCase()));
      const rows = await Promise.all(
        ['Development', 'Staging', 'Production']
          .filter((name) => !existing.has(name.toLowerCase()))
          .map(async (name) => {
            const id = crypto.randomUUID();
            return {
              id,
              service_id: service.id,
              name,
              payload: await encryptVariables(vaultKey, state.profile!.id, id, []),
            };
          }),
      );
      vaultMemory.assert(vaultKey, epoch);
      if (rows.length) {
        await repository.addEnvironments(rows);
        if (!environment) setEnvironmentId(rows[0].id);
      }
      await reload();
    });
  }
  const library = (
    <ProjectLibrary
      state={state}
      onOpen={(id) => {
        chooseService(id);
        navigate('/');
      }}
      onCreate={() => setEntity({ table: 'projects', parentId: state.profile!.id })}
      onOrganize={() => {
        setOrganizingProjects([...state.projects]);
        setMobileNav(false);
      }}
    />
  );
  const navigation = (
    <>
      <Link to="/projects" className="brand">
        <span className="brand-icon">
          <Anchor size={23} />
        </span>
        <span>
          EnvHarbor<span className="brand-sub">PERSONAL VAULT</span>
        </span>
      </Link>
      <div className="workspace-label">
        <span className="avatar">P</span>
        <div>
          My workspace<small>Personal account</small>
        </div>
        <ShieldCheck size={16} />
      </div>
      <div className="nav-heading">
        <span>PROJECTS</span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Organize projects"
          disabled={state.projects.length < 2}
          onClick={() => {
            setOrganizingProjects([...state.projects]);
            setMobileNav(false);
          }}
        >
          <GripVertical size={16} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Add project"
          onClick={() => setEntity({ table: 'projects', parentId: state.profile!.id })}
        >
          <Plus size={16} />
        </Button>
      </div>
      <nav aria-label="Projects" className="project-nav">
        {state.projects.map((p) => (
          <div key={p.id}>
            <Link
              to="/"
              className={
                'project-link ' +
                (p.id === project?.id && location.pathname === '/' ? 'active' : '')
              }
              onClick={() => chooseService(p.id)}
            >
              <ChevronDown size={14} />
              <Folder size={17} />
              <span>{p.name}</span>
            </Link>
            {p.id === project?.id && (
              <div className="service-nav">
                {state.services
                  .filter((s) => s.project_id === p.id)
                  .map((s) => (
                    <Link
                      to="/"
                      key={s.id}
                      className={'service-link ' + (s.id === service?.id ? 'active-service' : '')}
                      onClick={() => chooseService(p.id, s.id)}
                    >
                      <Layers size={15} />
                      {s.name}
                    </Link>
                  ))}
                <button
                  className="service-link add-link"
                  onClick={() => setEntity({ table: 'services', parentId: p.id })}
                >
                  <Plus size={14} />
                  Add service
                </button>
              </div>
            )}
          </div>
        ))}
        {!state.projects.length && (
          <p className="muted small nav-empty">Your projects will appear here.</p>
        )}
      </nav>
      <Button
        className="new-project"
        variant="outline"
        onClick={() => setEntity({ table: 'projects', parentId: state.profile!.id })}
      >
        <FolderPlus size={16} />
        New project
      </Button>
      <div className="sidebar-bottom">
        <nav aria-label="Workspace">
          <Link
            to="/projects"
            onClick={() => setMobileNav(false)}
            className={location.pathname === '/projects' ? 'active' : ''}
          >
            <Folder size={18} />
            Project Library
          </Link>
          <Link
            to="/backups"
            className={location.pathname === '/backups' ? 'active' : ''}
            onClick={() => setMobileNav(false)}
          >
            <Archive size={18} />
            Backups & recovery
          </Link>
          <Link
            to="/settings"
            className={location.pathname === '/settings' ? 'active' : ''}
            onClick={() => setMobileNav(false)}
          >
            <Settings size={18} />
            Settings
          </Link>
        </nav>
        <div className="sidebar-security">
          <ShieldCheck size={18} />
          <div>
            Encrypted in your browser<small>Only you hold the keys.</small>
          </div>
        </div>
        <div className="sidebar-version">
          v{__APP_VERSION__}
          <span>{__COMMIT_SHA__.slice(0, 7)}</span>
        </div>
      </div>
    </>
  );
  return (
    <div className="app-shell">
      <aside
        className="sidebar"
        inert={!!organizing || !!organizingProjects || !!organizingServices}
      >
        {navigation}
      </aside>
      <Dialog title="Navigation" open={mobileNav} onOpenChange={setMobileNav}>
        <div className="mobile-navigation">{navigation}</div>
      </Dialog>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <Button
              className="mobile-menu"
              variant="ghost"
              size="icon"
              aria-label="Open navigation"
              disabled={!!organizing || !!organizingProjects || !!organizingServices}
              onClick={() => setMobileNav(true)}
            >
              <Menu size={20} />
            </Button>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <strong>
              {location.pathname === '/backups'
                ? 'Backups & recovery'
                : location.pathname === '/settings'
                  ? 'Settings'
                  : location.pathname === '/projects'
                    ? 'Project Library'
                    : (project?.name ?? 'Project Library')}
            </strong>
          </div>
          <div className="topbar-actions">
            <span className="session-status">
              <span />
              Vault unlocked
            </span>
            <Button variant="outline" size="sm" onClick={() => vaultMemory.lock()}>
              <LockKeyhole size={15} />
              Lock vault
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              onClick={() => {
                vaultMemory.lock();
                if (demoMode) window.location.reload();
                else void signOut().catch(() => window.location.reload());
              }}
            >
              <LogOut size={17} />
            </Button>
          </div>
        </header>
        {demoMode && (
          <div className="demo-banner">
            Synthetic demo · changes live in memory and disappear on reload. Never enter real
            credentials.
          </div>
        )}
        <main className="main-content">
          {error && (
            <div role="alert" className="error-banner">
              <span>{error}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Dismiss error"
                onClick={() => setError('')}
              >
                <X size={16} />
              </Button>
            </div>
          )}
          {!organizing &&
            !organizingProjects &&
            !organizingServices &&
            ['/', '/projects'].includes(location.pathname) && <BackupReminder state={state} />}
          {organizingServices ? (
            <ServiceOrganizer
              {...organizingServices}
              vaultKey={vaultKey}
              epoch={epoch}
              reload={reload}
              notify={setNotice}
              onClose={() => setOrganizingServices(null)}
            />
          ) : organizingProjects ? (
            <ProjectOrganizer
              projects={organizingProjects}
              vaultId={state.profile!.id}
              vaultKey={vaultKey}
              epoch={epoch}
              reload={reload}
              notify={setNotice}
              onClose={() => setOrganizingProjects(null)}
            />
          ) : organizing ? (
            <EnvironmentOrganizer
              environments={organizing.environments}
              environmentId={organizing.environment.id}
              serviceName={organizing.serviceName}
              vaultId={state.profile!.id}
              vaultKey={vaultKey}
              epoch={epoch}
              reload={reload}
              notify={setNotice}
              onClose={() => setOrganizing(null)}
            />
          ) : (
            <Routes>
              <Route path="/projects" element={library} />
              <Route
                path="/"
                element={
                  project ? (
                    <>
                      <div className="page-heading">
                        <div>
                          <span className="eyebrow">YOUR CONFIGURATION, ORGANIZED</span>
                          <h1>{project?.name ?? 'Your projects'}</h1>
                          <p className="muted">
                            Everything your project needs. Safely in one place.
                          </p>
                        </div>
                        {project && (
                          <div className="heading-actions">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={services.length < 2}
                              title={
                                services.length < 2 ? 'Add a second service to organize' : undefined
                              }
                              onClick={() =>
                                setOrganizingServices({
                                  projectId: project.id,
                                  projectName: project.name,
                                  services: [...services],
                                })
                              }
                            >
                              <GripVertical size={15} />
                              Organize services
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setEntity({
                                  table: 'projects',
                                  parentId: state.profile!.id,
                                  id: project.id,
                                  name: project.name,
                                })
                              }
                            >
                              <Pencil size={15} />
                              Rename project
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Delete project"
                              onClick={() =>
                                setDeleteEntity({
                                  table: 'projects',
                                  id: project.id,
                                  name: project.name,
                                })
                              }
                            >
                              <Trash2 size={17} />
                            </Button>
                          </div>
                        )}
                      </div>
                      {!service ? (
                        <Empty
                          icon="service"
                          title="Add your first service."
                          description="Keep your API, storefront, and other applications organized independently."
                          action={
                            <Button
                              onClick={() => setEntity({ table: 'services', parentId: project.id })}
                            >
                              <Plus size={17} />
                              Add service
                            </Button>
                          }
                        />
                      ) : (
                        <>
                          <div className="service-heading">
                            <div>
                              <Layers size={18} />
                              <h2>{service.name}</h2>
                              <span className="tag">Service</span>
                            </div>
                            <div>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Rename service"
                                onClick={() =>
                                  setEntity({
                                    table: 'services',
                                    parentId: project.id,
                                    id: service.id,
                                    name: service.name,
                                  })
                                }
                              >
                                <Pencil size={16} />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Delete service"
                                onClick={() =>
                                  setDeleteEntity({
                                    table: 'services',
                                    id: service.id,
                                    name: service.name,
                                  })
                                }
                              >
                                <Trash2 size={16} />
                              </Button>
                            </div>
                          </div>
                          {comparing && environment && (
                            <EnvironmentComparison
                              key={service.id}
                              environments={environments}
                              initialId={environment.id}
                              vaultId={state.profile!.id}
                              vaultKey={vaultKey}
                              epoch={epoch}
                              reload={reload}
                              onClose={() => setComparing(false)}
                            />
                          )}
                          <div className="environment-bar">
                            <div
                              className="environment-tabs"
                              role="tablist"
                              aria-label="Environments"
                            >
                              {environments.map((e) => (
                                <button
                                  role="tab"
                                  id={'tab-' + e.id}
                                  aria-controls="variables-panel"
                                  aria-selected={e.id === environment?.id}
                                  key={e.id}
                                  className={e.id === environment?.id ? 'selected' : ''}
                                  onClick={() => setEnvironmentId(e.id)}
                                >
                                  <span
                                    className={
                                      e.name.toLowerCase() === 'production'
                                        ? 'env-dot production'
                                        : 'env-dot'
                                    }
                                  />
                                  {e.name}
                                </button>
                              ))}
                            </div>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                setEntity({ table: 'environments', parentId: service.id })
                              }
                            >
                              <Plus size={15} />
                              Environment
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={environments.length < 2}
                              onClick={() => setComparing(true)}
                              title={
                                environments.length < 2
                                  ? 'Add a second environment to compare'
                                  : undefined
                              }
                            >
                              <ArrowLeftRight size={15} />
                              Compare environments
                            </Button>
                          </div>
                          {!environment ? (
                            <Empty
                              icon="environment"
                              title="Give this service an environment."
                              description="Start with Development, Staging, and Production, or create your own."
                              action={
                                <Button disabled={busy} onClick={() => void addDefaults()}>
                                  Create suggested environments
                                </Button>
                              }
                            />
                          ) : (
                            <div
                              id="variables-panel"
                              role="tabpanel"
                              aria-labelledby={'tab-' + environment.id}
                            >
                              <Variables
                                key={environment.id + ':' + environment.revision}
                                environment={environment}
                                vaultId={state.profile!.id}
                                vaultKey={vaultKey}
                                epoch={epoch}
                                reload={reload}
                                notify={setNotice}
                                onOrganize={() =>
                                  setOrganizing({
                                    environments: [...environments],
                                    environment,
                                    serviceName: service.name,
                                  })
                                }
                                onRename={() =>
                                  setEntity({
                                    table: 'environments',
                                    parentId: service.id,
                                    id: environment.id,
                                    name: environment.name,
                                  })
                                }
                                onDelete={() =>
                                  setDeleteEntity({
                                    table: 'environments',
                                    id: environment.id,
                                    name: environment.name,
                                  })
                                }
                              />
                            </div>
                          )}
                        </>
                      )}
                      <div className="bottom-caption">
                        <ShieldCheck size={15} />
                        <span>Values are encrypted before they leave your browser.</span>
                        <span className="spacer" />
                        <CircleHelp size={15} />
                        <span>Locks after 5 minutes of inactivity</span>
                      </div>
                    </>
                  ) : (
                    library
                  )
                }
              />
              <Route
                path="/backups"
                element={
                  <Backups
                    state={state}
                    vaultKey={vaultKey}
                    epoch={epoch}
                    reload={reload}
                    notify={setNotice}
                  />
                }
              />
              <Route
                path="/settings"
                element={
                  <>
                    <div className="page-heading">
                      <div>
                        <span className="eyebrow">MAKE YOURSELF AT HOME</span>
                        <h1>Settings</h1>
                        <p className="muted">A few preferences for your personal workspace.</p>
                      </div>
                    </div>
                    <section className="settings-section">
                      <h2>Appearance</h2>
                      <p className="muted">Choose a theme, or follow your device.</p>
                      <div className="theme-options">
                        {(['system', 'light', 'dark'] as const).map((t) => (
                          <Button
                            variant={theme === t ? 'default' : 'outline'}
                            key={t}
                            onClick={() => setTheme(t)}
                          >
                            {t === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
                            <span className="capitalize">{t}</span>
                            {theme === t && <Check size={14} />}
                          </Button>
                        ))}
                      </div>
                    </section>
                    <section className="settings-section">
                      <h2>Vault security</h2>
                      <p className="muted">
                        AES-256-GCM encryption · GitHub login and MFA · 5-minute automatic lock.
                      </p>
                      <p className="muted">
                        Your passphrase and recovery key never leave this browser. Account access
                        recovery and vault decryption are separate.
                      </p>
                      <Button variant="outline" onClick={() => vaultMemory.lock()}>
                        <LockKeyhole size={16} />
                        Lock now
                      </Button>
                    </section>
                    <PassphraseSettings state={state} vaultKey={vaultKey} epoch={epoch} />
                    <section className="settings-section">
                      <h2>Application</h2>
                      <p className="muted">
                        EnvHarbor v{__APP_VERSION__} · commit {__COMMIT_SHA__.slice(0, 7)}
                      </p>
                      <p className="muted">
                        No analytics, third-party scripts, or persistent decrypted storage.
                      </p>
                    </section>
                  </>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          )}
        </main>
        <footer className="app-footer">
          <Anchor size={14} />
          EnvHarbor<span>Your projects. Your variables. One vault.</span>
        </footer>
      </div>
      <div role="status" aria-live="polite" className={notice ? 'toast' : 'sr-only'}>
        {notice && (
          <>
            <Check size={16} />
            {notice}
          </>
        )}
      </div>
      <EntityForm
        key={entity ? entity.table + (entity.id ?? 'new') : 'closed'}
        entity={entity}
        busy={busy}
        onClose={() => setEntity(null)}
        onSave={saveEntity}
      />
      <Dialog
        title="Delete this item?"
        description="This permanently deletes the item and everything inside it. Download an encrypted backup first if you may need it later."
        open={!!deleteEntity}
        onOpenChange={(open) => {
          if (!open) setDeleteEntity(null);
        }}
      >
        <p>
          Delete <strong>{deleteEntity?.name}</strong>?
        </p>
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setDeleteEntity(null)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (deleteEntity) {
                  await repository.remove(deleteEntity.table, deleteEntity.id);
                  setDeleteEntity(null);
                  setProjectId('');
                  setServiceId('');
                  setEnvironmentId('');
                  await reload();
                  setNotice('Item deleted.');
                }
              })
            }
          >
            Delete permanently
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
function EntityForm({
  entity,
  busy,
  onClose,
  onSave,
}: {
  entity: EntityDialog | null;
  busy: boolean;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(entity?.name ?? '');
  const label =
    entity?.table === 'projects'
      ? 'project'
      : entity?.table === 'services'
        ? 'service'
        : 'environment';
  return (
    <Dialog
      title={(entity?.id ? 'Rename ' : 'Create ') + label}
      open={!!entity}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && name.trim() && (!entity?.id || name.trim() !== entity.name))
            void onSave(name.trim());
        }}
      >
        <label>
          Name
          <input
            autoFocus
            value={name}
            maxLength={100}
            required
            onChange={(e) => setName(e.target.value)}
            placeholder={
              label === 'project'
                ? 'e.g. Caffeinawa'
                : label === 'service'
                  ? 'e.g. Storefront'
                  : 'e.g. Development'
            }
          />
        </label>
        <div className="dialog-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy || !name.trim() || Boolean(entity?.id && name.trim() === entity.name)}
          >
            {busy ? 'Saving…' : entity?.id ? 'Save changes' : 'Create ' + label}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
