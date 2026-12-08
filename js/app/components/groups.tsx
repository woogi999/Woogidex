// The hub's Groups panel: the list of groups (yours, and ones to discover),
// a new group's form, and one group's page (posts, about, members), laid out
// like a Facebook group with Reddit's sorting and rules. Data and actions:
// js/features/groups.ts. CSS: core css/groups.css.

import { useEffect, useRef, useState } from 'react';
import { api, state } from '../../core/app.ts';
import { Icon } from './Icon.tsx';
import { ColorInput } from './ColorInput.tsx';
import { Link } from './Link.tsx';
import { Avatar } from './Avatar.tsx';
import { ShieldedArt } from './ShieldedArt.tsx';
import { cropThen } from '../dialogs/cropImage.tsx';
import { FeedCard, FeedSkeleton, PostComposer, timeAgo } from './feed.tsx';
import { SkeletonRows } from './Skeleton.tsx';
import { HelpTip } from './HelpTip.tsx';
import { Modal } from './Modal.tsx';
import { registerDialog, openDialog, type DialogProps } from '../dialogs.tsx';
import { staggerIn } from '../../core/motion.ts';
import { useSlide } from '../hooks.ts';
import type { Group, GroupDraft, GroupTab, GroupSort, GroupRoleRow, Member, MemberAction, ToolboxItem, ToolboxMode } from '../../features/groups.ts';
import { GROUP_PERMS } from '../../features/groups.ts';
import { openTierMaker, type GroupContext } from '../dialogs/tierMaker.tsx';
import { changelog, cleanTierList, newTierList } from '../../features/tier-lists.ts';
import { pageRootFor } from '../../core/scroll-root.ts';

const GROUP_TAB_ORDER: GroupTab[] = ['posts', 'toolbox', 'about', 'members', 'settings'];
const COLORS = ['', '#e0245e', '#f08030', '#d4a017', '#2d8a3e', '#1f9eb3', '#2c5aa0', '#55607a'];

/** The group's own color, or the site accent. */
const tint = (g: Pick<Group, 'color'>) => ({ '--group': g.color || 'var(--accent)' } as React.CSSProperties);

export function GroupsPanel() {
    const v = api.groupsState().view;
    if (v.kind === 'new') return <NewGroup />;
    if (v.kind === 'group') return <GroupPage slug={v.slug} tab={v.tab} />;
    return <GroupList />;
}

/** A group's picture, or its letter tile (the first letter on the group's color) when it has none. */
export function GroupTile({ group, size = 'md' }: { group: Pick<Group, 'name' | 'color'> & { avatar_url?: string }; size?: 'sm' | 'md' | 'lg' }) {
    if (group.avatar_url) {
        // community art goes through the art shield, like profile pictures
        return <span className={`group-tile group-tile-${size} has-art`} style={tint(group)} aria-hidden="true"><ShieldedArt src={group.avatar_url} className="group-tile-art" /></span>;
    }
    return <span className={`group-tile group-tile-${size}`} style={tint(group)} aria-hidden="true">{(group.name || '?').trim().charAt(0).toUpperCase()}</span>;
}

/** The group's banner: its own picture, or a wash of the group's color. */
function GroupCover({ group }: { group: Pick<Group, 'banner_url'> }) {
    return (
        <div className={`group-cover${group.banner_url ? ' has-art' : ''}`}>
            {group.banner_url && <ShieldedArt src={group.banner_url} className="group-cover-art" />}
        </div>
    );
}

const memberLabel = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'member' : 'members'}`;

// ==================== the list ====================

function GroupList() {
    const s = api.groupsState();
    const [query, setQuery] = useState('');
    const q = query.trim().toLowerCase();
    const mineIds = new Set<string>([...s.mine.values()].filter((m: any) => m.status === 'active' || m.status === 'pending').map((m: any) => m.group_id));
    const all: Group[] = s.list.items.filter((g: Group) => !q || `${g.name} ${g.description} ${g.slug}`.toLowerCase().includes(q));
    const mine = all.filter(g => mineIds.has(g.id));
    const discover = all.filter(g => !mineIds.has(g.id));
    return (
        <div className="groups">
            <header className="groups-head">
                <div>
                    <h2>Groups</h2>
                    <p>Find your people: art clubs, regional dex projects, battle teams and more.</p>
                </div>
                <button type="button" className="btn btn-primary" onClick={() => api.showGroupView({ kind: 'new' })}><Icon name="plus" size={16} /> Create group</button>
            </header>
            <input type="search" className="groups-search" placeholder="Search groups" aria-label="Search groups" value={query} onChange={e => setQuery(e.target.value)} />
            {s.list.error && <div className="feed-empty"><Icon name="exclamation-triangle" size={20} /><p>{s.list.error}</p></div>}
            {!s.list.loaded && s.list.loading && <SkeletonRows count={5} avatar label="Loading groups" />}
            {s.list.loaded && (
                <>
                    {mine.length > 0 && (
                        <section className="groups-section">
                            <h3>Your groups</h3>
                            <div className="groups-rows">{mine.map(g => <GroupRow key={g.id} group={g} />)}</div>
                        </section>
                    )}
                    <section className="groups-section">
                        <h3>{mine.length ? 'Discover' : 'Popular groups'}</h3>
                        {discover.length
                            ? <div className="groups-rows">{discover.map(g => <GroupRow key={g.id} group={g} />)}</div>
                            : <div className="feed-empty"><Icon name="user-group" size={26} /><p>{q ? 'No groups match that.' : 'No groups yet. Make the first one!'}</p></div>}
                    </section>
                </>
            )}
        </div>
    );
}

function GroupRow({ group }: { group: Group }) {
    const status = api.myGroupStatus(group.id);
    return (
        <div className="group-row" style={tint(group)}>
            <Link to={`groups/${group.slug}`} className="group-row-main">
                <GroupTile group={group} />
                <span className="group-row-text">
                    <strong>{group.name}</strong>
                    <small>
                        <Icon name={group.visibility === 'private' ? 'lock-closed' : 'globe-alt'} size={12} />
                        {group.visibility === 'private' ? 'Private' : 'Public'} · {memberLabel(group.member_count)} · {group.post_count} posts
                    </small>
                    {group.description && <span className="group-row-desc">{group.description}</span>}
                </span>
            </Link>
            <JoinButton group={group} status={status} compact />
        </div>
    );
}

function JoinButton({ group, status, compact }: { group: Group; status: string | null; compact?: boolean }) {
    const [busy, setBusy] = useState(false);
    const run = async (fn: () => Promise<unknown>) => { setBusy(true); await fn(); setBusy(false); };
    if (status === 'banned') return <span className="group-status-chip">Banned</span>;
    if (status === 'active') {
        if (compact) return <span className="group-status-chip is-in"><Icon name="check" size={12} /> Joined</span>;
        return api.myGroupRole(group.id) === 'owner'
            ? <span className="group-status-chip is-in"><Icon name="star" size={12} /> Owner</span>
            : <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run(() => api.leaveGroup(group))}><Icon name="check" size={14} /> Joined</button>;
    }
    if (status === 'pending') return <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run(() => api.leaveGroup(group))}>Requested</button>;
    return (
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api.joinGroup(group))}>
            {group.visibility === 'private' && !api.groupsState().invites[group.id] ? 'Ask to join' : 'Join'}
        </button>
    );
}

// ==================== a new group ====================

function NewGroup() {
    const [d, setD] = useState<GroupDraft>({ name: '', slug: '', description: '', rules: '', visibility: 'public', color: '' });
    const [slugTouched, setSlugTouched] = useState(false);
    const [busy, setBusy] = useState(false);
    const set = (patch: Partial<GroupDraft>) => setD(cur => ({ ...cur, ...patch }));
    const slugOk = api.SLUG_PATTERN.test(d.slug);
    const nameOk = d.name.trim().length >= 3;
    async function submit() {
        if (busy || !slugOk || !nameOk) return;
        setBusy(true);
        await api.createGroup(d);
        setBusy(false);
    }
    return (
        <div className="groups groups-new">
            <Link to="groups" className="link-btn groups-back"><Icon name="arrow-left" size={14} /> All groups</Link>
            <div className="groups-new-grid">
                <form className="groups-form" onSubmit={e => { e.preventDefault(); submit(); }}>
                    <h2>Create a group</h2>
                    <GroupFields d={d} set={set} />
                    <div className="form-group">
                        <label htmlFor="group-slug">Address</label>
                        <div className="groups-slug">
                            <span>/groups/</span>
                            <input id="group-slug" type="text" value={d.slug} maxLength={32} autoComplete="off" spellCheck={false}
                                onChange={e => { setSlugTouched(true); set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }); }}
                                onFocus={() => { if (!slugTouched && !d.slug) set({ slug: api.slugFromName(d.name) }); }} />
                        </div>
                        <p className="field-hint">{d.slug && !slugOk ? '3 to 32 letters, numbers or dashes, with no dash at the start or end.' : 'The link to your group. You cannot change it later.'}</p>
                    </div>
                    <div className="modal-actions">
                        <button type="button" className="btn btn-secondary" onClick={() => api.showGroupView({ kind: 'list' })}>Cancel</button>
                        <button type="submit" className="btn btn-primary" disabled={busy || !slugOk || !nameOk}>{busy ? 'Creating…' : 'Create group'}</button>
                    </div>
                </form>
                <aside className="groups-preview" aria-label="Preview">
                    <span className="groups-preview-label">Preview</span>
                    <div className="group-cover is-preview" style={tint(d)} />
                    <div className="group-preview-body">
                        <GroupTile group={{ name: d.name || 'Group', color: d.color }} size="lg" />
                        <strong>{d.name || 'Group name'}</strong>
                        <small><Icon name={d.visibility === 'private' ? 'lock-closed' : 'globe-alt'} size={12} /> {d.visibility === 'private' ? 'Private' : 'Public'} group · 1 member</small>
                        {d.description && <p>{d.description}</p>}
                    </div>
                </aside>
            </div>
        </div>
    );
}

/** Name, description, privacy, rules and color: shared by the new-group form and the settings dialog. */
function GroupFields({ d, set, lockVisibility }: { d: Omit<GroupDraft, 'slug'>; set: (p: Partial<GroupDraft>) => void; lockVisibility?: boolean }) {
    return (
        <>
            <div className="form-group">
                <label htmlFor="group-name">Name</label>
                <input id="group-name" type="text" value={d.name} maxLength={50} placeholder="Regional Dex Makers" autoFocus
                    onChange={e => set({ name: e.target.value })} />
            </div>
            <div className="form-group">
                <label htmlFor="group-desc">What is it about? <span className="label-optional">(optional)</span></label>
                <textarea id="group-desc" rows={3} maxLength={500} value={d.description} onChange={e => set({ description: e.target.value })} />
            </div>
            <fieldset className="form-group groups-privacy" disabled={lockVisibility}>
                <legend>Who can see it</legend>
                {([['public', 'globe-alt', 'Public', 'Anyone can see the posts and join.'],
                    ['private', 'lock-closed', 'Private', 'Anyone can find the group, but only members see the posts. A moderator lets each person in.']] as const).map(([key, icon, label, desc]) => (
                    <label key={key} className={`groups-privacy-opt${d.visibility === key ? ' is-on' : ''}`}>
                        <input type="radio" name="group-visibility" value={key} checked={d.visibility === key} onChange={() => set({ visibility: key })} />
                        <Icon name={icon} size={18} />
                        <span><strong>{label}</strong><small>{desc}</small></span>
                    </label>
                ))}
                {lockVisibility && <p className="field-hint">Only the owner can change this.</p>}
            </fieldset>
            <div className="form-group">
                <label htmlFor="group-rules">Rules <span className="label-optional">(one a line, optional)</span></label>
                <textarea id="group-rules" rows={4} maxLength={2000} value={d.rules} placeholder={'Be kind\nCredit the artist\nNo AI art'}
                    onChange={e => set({ rules: e.target.value })} />
            </div>
            <div className="form-group">
                <span className="groups-color-label">Color</span>
                <div className="groups-colors" role="radiogroup" aria-label="Group color">
                    {COLORS.map(c => (
                        <button key={c || 'accent'} type="button" role="radio" aria-checked={d.color === c} aria-label={c || 'Site color'}
                            className={`groups-color${d.color === c ? ' is-on' : ''}`} style={{ background: c || 'var(--accent)' }} onClick={() => set({ color: c })} />
                    ))}
                </div>
            </div>
        </>
    );
}

// ==================== one group ====================

function GroupPage({ slug, tab }: { slug: string; tab: GroupTab }) {
    // each tab's content slides in from the side of its tab (before any early return: a hook)
    const pane = useSlide(tab, GROUP_TAB_ORDER);
    const s = api.groupsState();
    const entry = s.bySlug[slug];
    const group: Group | null = entry?.group || null;
    if (!group) {
        if (entry?.error) {
            return (
                <div className="groups">
                    <div className="feed-empty"><Icon name="exclamation-triangle" size={24} /><p>{entry.error}</p>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => api.showGroupView({ kind: 'list' })}>All groups</button></div>
                </div>
            );
        }
        return <div className="groups"><div className="group-cover skel" /><SkeletonRows count={4} avatar label="Loading the group" /></div>;
    }
    const status = api.myGroupStatus(group.id);
    const member = status === 'active';
    const canSee = group.visibility === 'public' || member || !!api.isStaff?.();
    // Manage shows when your roles let you edit the group, its roles or its chat
    const mod = api.canInGroup(group.id, 'edit_group') || api.canInGroup(group.id, 'manage_roles') || api.canInGroup(group.id, 'manage_chat');
    const go = (t: GroupTab) => api.showGroupView({ kind: 'group', slug, tab: t });
    // Settings is a tab, for the people who can change something there
    const tabs: GroupTab[] = mod ? ['posts', 'toolbox', 'about', 'members', 'settings'] : ['posts', 'toolbox', 'about', 'members'];
    const LABEL: Record<GroupTab, string> = { posts: 'Posts', toolbox: 'Toolbox', about: 'About', members: 'Members', settings: 'Settings' };
    return (
        <div className="groups group-page" style={tint(group)}>
            <Link to="groups" className="link-btn groups-back"><Icon name="arrow-left" size={14} /> All groups</Link>
            <GroupCover group={group} />
            <header className="group-head">
                <GroupTile group={group} size="lg" />
                <div className="group-head-text">
                    <h1>{group.name}</h1>
                    <p>
                        <Icon name={group.visibility === 'private' ? 'lock-closed' : 'globe-alt'} size={13} />
                        {group.visibility === 'private' ? 'Private group' : 'Public group'} · {memberLabel(group.member_count)}
                    </p>
                </div>
                <div className="group-head-actions">
                    <JoinButton group={group} status={status} />
                    {member && <GroupChatButton group={group} />}
                    <button type="button" className="btn btn-secondary btn-sm" title="Copy link" aria-label="Copy the group link"
                        onClick={() => { navigator.clipboard?.writeText(api.groupShareUrl(group)); api.showToast?.('Link copied.', 'success'); }}>
                        <Icon name="link" size={14} />
                    </button>
                </div>
            </header>
            {!member && status !== 'banned' && <InviteBanner group={group} />}
            <nav className="tabs group-tabs" role="tablist" aria-label="Group">
                {tabs.map(t => (
                    <button key={t} type="button" role="tab" aria-selected={tab === t} className={`tab${tab === t ? ' active' : ''}`} onClick={() => go(t)}>
                        {t === 'settings' && <Icon name="cog-6-tooth" size={14} />}{LABEL[t]}
                    </button>
                ))}
            </nav>
            <div className="group-body">
                <div className="group-main" ref={pane}>
                    {tab === 'posts' && (canSee ? <GroupPosts group={group} member={member} /> : <PrivateNotice group={group} status={status} />)}
                    {tab === 'toolbox' && (canSee ? <GroupToolbox group={group} /> : <PrivateNotice group={group} status={status} />)}
                    {tab === 'about' && <GroupAbout group={group} />}
                    {tab === 'members' && (canSee ? <GroupMembers group={group} /> : <PrivateNotice group={group} status={status} />)}
                    {tab === 'settings' && (mod
                        ? <GroupSettings key={group.id} group={group} />
                        : <div className="feed-empty"><Icon name="lock-closed" size={20} /><p>Only the people who run this group can change its settings.</p></div>)}
                </div>
                {tab !== 'about' && tab !== 'settings' && (
                    <aside className="group-side" aria-label="About this group">
                        <GroupAbout group={group} compact />
                    </aside>
                )}
            </div>
        </div>
    );
}

// ==================== the connected chat ====================

/** Opens the group's chat, or joins it. Shown to members once a chat is connected. */
function GroupChatButton({ group }: { group: Group }) {
    const chat = api.groupsState().chats[group.id];
    if (!chat) return null;
    const inIt = (api.messagingState?.().conversations || []).some((c: any) => c.id === chat);
    return (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => inIt ? api.openMessages?.(chat) : api.joinGroupChat(group)}
            title={inIt ? 'Open the group’s chat' : 'Join the group’s chat'}>
            <Icon name="chat-bubble-left-right" size={14} /> {inIt ? 'Group chat' : 'Join the chat'}
        </button>
    );
}

/** Manage > Group chat: connect one of your group chats, or disconnect the one in place. */
function ChatLink({ group }: { group: Group }) {
    const chat = api.groupsState().chats[group.id];
    // a chat can be connected only by its owner (link_group_chat checks it again)
    const mine = (api.messagingState?.().conversations || []).filter((c: any) => c.kind === 'group' && c.my_role === 'owner');
    const [pick, setPick] = useState('');
    const current = (api.messagingState?.().conversations || []).find((c: any) => c.id === chat);
    return (
        <section className="groups-chat-link">
            <h3>Group chat<HelpTip label="About the group chat"><p>Connect one of your group chats. Members can then join it from the group page.</p><p>A member who leaves the group also leaves the chat. Messages stay end-to-end encrypted.</p></HelpTip></h3>
            {chat ? (
                <div className="groups-chat-row">
                    <span><Icon name="chat-bubble-left-right" size={16} /> {current ? api.conversationTitle?.(current) : 'A connected chat'}</span>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => api.linkGroupChat(group, null)}>Disconnect</button>
                </div>
            ) : mine.length ? (
                <div className="groups-chat-row">
                    <select value={pick} onChange={e => setPick(e.target.value)} aria-label="Group chat to connect">
                        <option value="">Pick one of your group chats…</option>
                        {mine.map((c: any) => <option key={c.id} value={c.id}>{api.conversationTitle?.(c) || 'Group chat'}</option>)}
                    </select>
                    <button type="button" className="btn btn-primary btn-sm" disabled={!pick} onClick={() => api.linkGroupChat(group, pick)}>Connect</button>
                </div>
            ) : <p className="groups-help">Make a group chat in Messages first. You must own the chat to connect it.</p>}
        </section>
    );
}

// ==================== Toolbox ====================
// A group's apps (like Facebook's games and widgets). Every group has it, on
// the Toolbox tab: nothing to switch on. The first app is the tier maker.

const TOOLBOX_APPS = [
    { key: 'tier_list', name: 'Tier maker', icon: 'trophy', blurb: 'Rank Fakémon, Pokémon, pictures or anything into tiers. For a format’s official tiers, or just for fun.' }
] as const;

function GroupToolbox({ group }: { group: Group }) {
    const t = api.groupsState().toolbox[group.id];
    const canMake = api.canInGroup(group.id, 'toolbox_create');
    const [mode, setMode] = useState<ToolboxMode>('curated');
    if (!t || (t.loading && !t.items.length)) return <SkeletonRows count={3} label="Loading the Toolbox" />;
    const ctx = (item: ToolboxItem | null): GroupContext => ({
        id: group.id, name: group.name, rowId: item?.id || null, mode: item?.mode || mode,
        canEdit: item ? api.canEditToolboxItem(item) : canMake
    });
    return (
        <div className="group-toolbox">
            <section className="group-apps" aria-label="Apps">
                {TOOLBOX_APPS.map(app => (
                    <div key={app.key} className="group-app">
                        <span className="group-app-icon"><Icon name={app.icon} size={22} /></span>
                        <span className="group-app-text"><strong>{app.name}</strong><small>{app.blurb}</small></span>
                        {canMake && (
                            <span className="group-app-new">
                                <select value={mode} onChange={e => setMode(e.target.value as ToolboxMode)} aria-label="Who ranks it">
                                    <option value="curated">One list, made by its makers</option>
                                    <option value="everyone">Everyone ranks, see the average</option>
                                </select>
                                <HelpTip label="About the two kinds of list"><p><strong>One list:</strong> the members with Toolbox rights make one list together.</p><p><strong>Everyone ranks:</strong> each member ranks a copy, and the group sees the average.</p></HelpTip>
                                <button type="button" className="btn btn-primary btn-sm" onClick={() => openTierMaker(newTierList(`${group.name} tiers`), null, false, ctx(null))}>
                                    <Icon name="plus" size={14} /> New
                                </button>
                            </span>
                        )}
                    </div>
                ))}
            </section>
            {t.error && <div className="feed-empty"><p>{t.error}</p></div>}
            {!t.error && !t.items.length && <div className="feed-empty"><Icon name="trophy" size={26} /><p>Nothing in the Toolbox yet.{canMake ? ' Make the first tier list.' : ''}</p></div>}
            {t.items.map((item: ToolboxItem) => {
                const list = cleanTierList(item.data);
                if (!list) return null;
                const top = list.tiers.filter(x => (list.placed[x.id] || []).length).slice(0, 3);
                const moves = changelog(list).length;
                return (
                    <article key={item.id} className="group-tier-card">
                        <button type="button" className="group-tier-open" onClick={() => openTierMaker(list, null, false, ctx(item))}>
                            <strong>{item.title} <span className={`group-mode is-${item.mode}`}>{item.mode === 'everyone' ? 'Everyone ranks' : 'Tier list'}</span></strong>
                            <small>{Object.keys(list.mons).length} in it{list.format ? ` · ${list.format}` : ''} · version {item.version} · {timeAgo(item.updated_at)} ago{moves ? ` · ${moves} change${moves === 1 ? '' : 's'}` : ''}</small>
                            {top.length > 0 && (
                                <span className="chat-tierlist-tiers">
                                    {top.map(x => <span key={x.id} className="chat-tierlist-tier"><b style={{ background: x.color }}>{x.name}</b> {(list.placed[x.id] || []).slice(0, 5).map(id => list.mons[id]?.name).join(', ')}</span>)}
                                </span>
                            )}
                        </button>
                        {api.canEditToolboxItem(item) && <button type="button" className="btn btn-secondary btn-sm" aria-label={`Delete ${item.title}`} onClick={() => api.deleteToolboxItem(group.id, item)}><Icon name="trash-2" size={14} /></button>}
                    </article>
                );
            })}
        </div>
    );
}

// ==================== roles ====================

/** Manage > Roles: the group's own roles and what each may do. */
function RolesEditor({ group }: { group: Group }) {
    const r = api.groupsState().roles[group.id];
    const [editing, setEditing] = useState<any | null>(null);
    const blank = { id: null, name: '', color: '#2c5aa0', perms: { post: true, toolbox_create: true }, is_default: false };
    if (!r) return null;
    return (
        <section className="groups-roles">
            <h3>Roles<HelpTip label="About roles"><p>The owner can do everything. Moderators can do everything but change roles.</p><p>Make your own roles for the rest, like Tier leader or Event host. The “everyone” role sets what every member can do.</p></HelpTip></h3>
            {r.items.map((role: GroupRoleRow) => (
                <div key={role.id} className="groups-role-row">
                    <span className="group-role" style={role.color ? { background: `color-mix(in srgb, ${role.color} 16%, transparent)`, color: role.color } : undefined}>{role.name}</span>
                    {role.is_default && <small>everyone</small>}
                    <span className="groups-role-perms">{GROUP_PERMS.filter(([p]) => role.perms[p]).map(([, label]) => label).join(', ') || 'No permissions'}</span>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing({ ...role, perms: { ...role.perms } })}>Edit</button>
                    <button type="button" className="btn btn-secondary btn-sm" aria-label={`Delete ${role.name}`} onClick={() => api.deleteGroupRole(group, role)}><Icon name="trash-2" size={14} /></button>
                </div>
            ))}
            {!editing && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(blank)}><Icon name="plus" size={14} /> New role</button>}
            {editing && (
                <div className="groups-role-edit">
                    <div className="groups-role-line">
                        <input type="text" value={editing.name} maxLength={24} placeholder="Tier leader" aria-label="Role name" onChange={e => setEditing({ ...editing, name: e.target.value })} />
                        <ColorInput value={editing.color || '#2c5aa0'} aria-label="Role colour" onChange={c => setEditing({ ...editing, color: c })} />
                        <label className="groups-check"><input type="checkbox" checked={editing.is_default} onChange={e => setEditing({ ...editing, is_default: e.target.checked })} /> Everyone has it</label>
                    </div>
                    <div className="groups-perm-grid">
                        {GROUP_PERMS.map(([p, label, desc]) => (
                            <label key={p} className="groups-check" title={desc}>
                                <input type="checkbox" checked={!!editing.perms[p]} disabled={!api.canInGroup(group.id, p)}
                                    onChange={e => setEditing({ ...editing, perms: { ...editing.perms, [p]: e.target.checked } })} />
                                <span><strong>{label}</strong><small>{desc}</small></span>
                            </label>
                        ))}
                    </div>
                    <div className="modal-actions">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                        <button type="button" className="btn btn-primary btn-sm" disabled={!editing.name.trim()} onClick={async () => { if (await api.saveGroupRole(group, editing)) setEditing(null); }}>Save role</button>
                    </div>
                </div>
            )}
        </section>
    );
}

/** "Someone invited you": join at once, also into a private group, or decline. */
function InviteBanner({ group }: { group: Group }) {
    const invite = api.groupsState().invites[group.id];
    const [busy, setBusy] = useState(false);
    if (!invite) return null;
    const run = async (fn: () => Promise<unknown>) => { setBusy(true); await fn(); setBusy(false); };
    return (
        <div className="group-invite-banner" role="status">
            <Icon name="envelope" size={16} />
            <p><strong>{invite.by}</strong> invited you to this group.</p>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api.joinGroup(group))}>Join</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run(() => api.declineGroupInvite(group))}>Decline</button>
        </div>
    );
}

/** Find people by name and invite them. The database checks the permission, blocks and bans. */
function GroupInviteDialog({ close, group, exclude }: DialogProps<{ group: Group; exclude: string[] }>) {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<any[]>([]);
    const [picked, setPicked] = useState<Map<string, any>>(new Map());
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        const q = query.trim();
        let live = true;
        const timer = setTimeout(async () => {
            const client = await api.getClient();
            let req = client.from('profiles').select('id, username, display_name, avatar_url').neq('id', state.user!.id).limit(12);
            if (q) {
                const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
                req = req.or(`username.ilike.${pattern},display_name.ilike.${pattern}`);
            } else {
                // nothing typed: the people you follow
                const ids = [...api.socialState().following].slice(0, 12);
                if (!ids.length) { if (live) setResults([]); return; }
                req = req.in('id', ids);
            }
            const { data } = await req;
            if (live) setResults((data || []).filter((p: any) => !exclude.includes(p.id)));
        }, 200);
        return () => { live = false; clearTimeout(timer); };
    }, [query]);
    const toggle = (p: any) => { const next = new Map(picked); if (next.has(p.id)) next.delete(p.id); else next.set(p.id, p); setPicked(next); };
    return (
        <Modal onClose={close} title={`Invite people to ${group.name}`} className="chat-dialog">
            <p className="field-hint">{group.visibility === 'private'
                ? 'An invite lets them into this private group at once. They get a notification.'
                : 'They get a notification with a link to the group.'}</p>
            <input type="search" placeholder="Search for someone by name" value={query} onChange={e => setQuery(e.target.value)} autoFocus />
            <div className="chat-dialog-list">
                {!results.length ? <div className="community-empty">{query ? 'Nobody by that name.' : 'Type a name, or follow some creators first.'}</div>
                    : results.map(p => (
                        <label key={p.id} className={`chat-pick${picked.has(p.id) ? ' is-picked' : ''}`}>
                            <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p)} />
                            <Avatar userId={p.id} url={p.avatar_url} name={p.display_name || p.username} className="feed-avatar" />
                            <span><strong>{p.display_name || p.username}</strong><small>@{p.username}</small></span>
                        </label>
                    ))}
            </div>
            <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
                <button type="button" className="btn btn-primary" disabled={!picked.size || busy}
                    onClick={async () => { setBusy(true); await api.inviteToGroup(group, [...picked.keys()]); setBusy(false); close(); }}>
                    Invite ({picked.size})
                </button>
            </div>
        </Modal>
    );
}
registerDialog('group-invite', GroupInviteDialog);

function PrivateNotice({ group, status }: { group: Group; status: string | null }) {
    return (
        <div className="feed-empty">
            <Icon name="lock-closed" size={26} />
            <p>{status === 'pending'
                ? 'Your request is in. A moderator will let you in soon.'
                : `${group.name} is private. Join it to see the posts and the members.`}</p>
        </div>
    );
}

function GroupPosts({ group, member }: { group: Group; member: boolean }) {
    const f = api.groupsState().feeds[group.id] || { items: [], loading: true, hasMore: false, sort: 'new', error: '' };
    const sentinel = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const el = sentinel.current;
        if (!el || typeof IntersectionObserver === 'undefined') return;
        const io = new IntersectionObserver(entries => {
            if (entries.some(e => e.isIntersecting) && f.hasMore && !f.loading) api.loadGroupFeed(group.id, { older: true });
        }, { root: pageRootFor(el), rootMargin: '600px' });
        io.observe(el);
        return () => io.disconnect();
    }, [group.id, f.hasMore, f.loading, f.items.length]);
    const sort = (s: GroupSort) => api.loadGroupFeed(group.id, { sort: s });
    const list = useRef<HTMLDivElement>(null);
    const fresh = !f.loading && f.items.length > 0 ? `${f.sort}:${f.items[0]?.id}` : '';
    useEffect(() => { if (fresh && list.current) staggerIn(Array.from(list.current.children)); }, [fresh]);
    return (
        <div className="group-posts">
            {member && <PostComposer group={{ id: group.id, name: group.name }} />}
            <div className="group-sort" role="group" aria-label="Sort posts">
                {([['new', 'clock', 'New'], ['top', 'arrow-trending-up', 'Top this month']] as const).map(([key, icon, label]) => (
                    <button key={key} type="button" className={`group-sort-btn${f.sort === key ? ' active' : ''}`} aria-pressed={f.sort === key} onClick={() => sort(key)}>
                        <Icon name={icon} size={14} /> {label}
                    </button>
                ))}
            </div>
            <div className="feed-list" ref={list}>
                {f.error && <div className="feed-empty"><Icon name="exclamation-triangle" size={20} /><p>{f.error}</p></div>}
                {!f.items.length && f.loading && <FeedSkeleton />}
                {!f.items.length && !f.loading && !f.error && (
                    <div className="feed-empty"><Icon name="chat-bubble-left-right" size={26} /><p>{member ? 'No posts yet. Start the first conversation!' : 'No posts yet.'}</p></div>
                )}
                {f.items.map((item: any) => <FeedCard key={`${item.kind}:${item.id}`} item={item} />)}
            </div>
            <div ref={sentinel} className="feed-sentinel" />
            {f.loading && f.items.length > 0 && <FeedSkeleton count={1} />}
        </div>
    );
}

function GroupAbout({ group, compact }: { group: Group; compact?: boolean }) {
    const rules = group.rules.split('\n').map(r => r.trim()).filter(Boolean);
    return (
        <div className={`group-about${compact ? ' is-compact' : ''}`}>
            <section>
                <h3>About</h3>
                {group.description ? <p className="group-about-desc">{group.description}</p> : !compact && <p className="group-about-desc is-empty">No description yet.</p>}
                <ul className="group-facts">
                    <li><Icon name={group.visibility === 'private' ? 'lock-closed' : 'globe-alt'} size={16} />
                        <span><strong>{group.visibility === 'private' ? 'Private' : 'Public'}</strong>
                            <small>{group.visibility === 'private' ? 'Only members see who is in it and what they post.' : 'Anyone can see who is in it and what they post.'}</small></span></li>
                    <li><Icon name="users" size={16} /><span><strong>{memberLabel(group.member_count)}</strong><small>{group.post_count} posts</small></span></li>
                    <li><Icon name="calendar-days" size={16} /><span><strong>Made {timeAgo(group.created_at)} ago</strong><small>{new Date(group.created_at).toLocaleDateString()}</small></span></li>
                </ul>
            </section>
            {rules.length > 0 && (
                <section>
                    <h3>Rules</h3>
                    <ol className="group-rules">{rules.map((r, i) => <li key={i}>{r}</li>)}</ol>
                </section>
            )}
        </div>
    );
}

// ==================== members ====================

function GroupMembers({ group }: { group: Group }) {
    const m = api.groupsState().members[group.id];
    const mod = ['approve_members', 'remove_members', 'ban_members'].some(p => api.canInGroup(group.id, p));
    const iAmOwner = api.myGroupRole(group.id) === 'owner' || !!api.isStaff?.();
    if (!m || (m.loading && !m.items.length)) return <SkeletonRows count={6} avatar label="Loading members" />;
    if (m.error) return <div className="feed-empty"><p>{m.error}</p></div>;
    const by = (st: string) => m.items.filter((x: Member) => x.status === st);
    const order = { owner: 0, moderator: 1, member: 2 } as Record<string, number>;
    const active = by('active').sort((a: Member, b: Member) => order[a.role] - order[b.role]);
    return (
        <div className="group-members">
            {mod && by('pending').length > 0 && (
                <section>
                    <h3>Waiting to join <span className="group-count">{by('pending').length}</span></h3>
                    {by('pending').map((x: Member) => (
                        <MemberRow key={x.user_id} m={x}>
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => api.moderateMember(group, x.user_id, 'approve')}>Let in</button>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => api.moderateMember(group, x.user_id, 'decline')}>Decline</button>
                        </MemberRow>
                    ))}
                </section>
            )}
            <section>
                <h3>Members <span className="group-count">{active.length}</span>
                    {api.canInGroup(group.id, 'invite_members') && (
                        <button type="button" className="btn btn-secondary btn-sm group-invite-btn"
                            onClick={() => openDialog('group-invite', { group, exclude: m.items.filter((x: Member) => x.status === 'active' || x.status === 'banned').map((x: Member) => x.user_id) })}>
                            <Icon name="user-plus" size={14} /> Invite people
                        </button>
                    )}
                </h3>
                {active.map((x: Member) => (
                    <MemberRow key={x.user_id} m={x}>
                        {x.role !== 'member' && <span className={`group-role is-${x.role}`}>{x.role === 'owner' ? 'Owner' : 'Moderator'}</span>}
                        {api.memberRoles(group.id, x.user_id).map((r: GroupRoleRow) => (
                            <span key={r.id} className="group-role" style={r.color ? { background: `color-mix(in srgb, ${r.color} 16%, transparent)`, color: r.color } : undefined}>{r.name}</span>
                        ))}
                        {(mod || api.canInGroup(group.id, 'manage_roles')) && x.user_id !== state.user?.id && x.role !== 'owner' && (x.role === 'member' || iAmOwner) && (
                            <MemberMenu group={group} m={x} owner={iAmOwner} />
                        )}
                    </MemberRow>
                ))}
            </section>
            {mod && by('banned').length > 0 && (
                <section>
                    <h3>Banned</h3>
                    {by('banned').map((x: Member) => (
                        <MemberRow key={x.user_id} m={x}>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => api.moderateMember(group, x.user_id, 'unban')}>Unban</button>
                        </MemberRow>
                    ))}
                </section>
            )}
        </div>
    );
}

const nameOf = (m: Member) => m.profile?.display_name || m.profile?.username || 'Someone';

function MemberRow({ m, children }: { m: Member; children?: React.ReactNode }) {
    return (
        <div className="group-member">
            <Link to={`profile/${m.user_id}`} className="group-member-main">
                <Avatar userId={m.user_id} url={m.profile?.avatar_url} name={nameOf(m)} className="feed-avatar feed-avatar-sm" />
                <span><strong>{nameOf(m)}</strong>{m.profile?.username && <small>@{m.profile.username}</small>}</span>
            </Link>
            <span className="group-member-actions">{children}</span>
        </div>
    );
}

function MemberMenu({ group, m, owner }: { group: Group; m: Member; owner: boolean }) {
    const [open, setOpen] = useState(false);
    const act = (a: MemberAction) => { setOpen(false); api.moderateMember(group, m.user_id, a, nameOf(m)); };
    return (
        <div className="feed-menu-wrap group-member-menu">
            <button type="button" className="feed-menu-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`Actions for ${nameOf(m)}`} onClick={() => setOpen(v => !v)}>
                <Icon name="ellipsis-horizontal" size={18} />
            </button>
            {open && (
                <div className="feed-menu feed-menu-right" role="menu" onMouseLeave={() => setOpen(false)}>
                    {owner && m.role === 'member' && <button type="button" role="menuitem" onClick={() => act('make_moderator')}><Icon name="shield-check" size={14} /> Make moderator</button>}
                    {owner && m.role === 'moderator' && <button type="button" role="menuitem" onClick={() => act('make_member')}><Icon name="user" size={14} /> Make member</button>}
                    {owner && <button type="button" role="menuitem" onClick={() => act('make_owner')}><Icon name="star" size={14} /> Make owner</button>}
                    {api.canInGroup(group.id, 'manage_roles') && (api.groupsState().roles[group.id]?.items || []).filter((r: GroupRoleRow) => !r.is_default).map((r: GroupRoleRow) => {
                        const has = api.memberRoles(group.id, m.user_id).some((x: GroupRoleRow) => x.id === r.id);
                        return (
                            <button key={r.id} type="button" role="menuitem" onClick={() => { setOpen(false); api.setMemberRole(group, m.user_id, r, !has, nameOf(m)); }}>
                                <Icon name={has ? 'check' : 'tag'} size={14} /> {has ? `Remove “${r.name}”` : `Give “${r.name}”`}
                            </button>
                        );
                    })}
                    {api.canInGroup(group.id, 'remove_members') && <button type="button" role="menuitem" onClick={() => act('remove')}><Icon name="user-minus" size={14} /> Remove</button>}
                    {api.canInGroup(group.id, 'ban_members') && <button type="button" role="menuitem" className="is-danger" onClick={() => act('ban')}><Icon name="no-symbol" size={14} /> Ban</button>}
                </div>
            )}
        </div>
    );
}

// ==================== settings ====================

// The group's Settings tab (it was a "Manage" window): the picture and
// banner, the details, the roles, the connected chat, and archiving. Each
// part shows only for the roles that allow it.

function GroupSettings({ group }: { group: Group }) {
    const owner = api.myGroupRole(group.id) === 'owner' || !!api.isStaff?.();
    const canEdit = api.canInGroup(group.id, 'edit_group');
    const start = { name: group.name, description: group.description, rules: group.rules, visibility: group.visibility, color: group.color };
    const [d, setD] = useState(start);
    const [busy, setBusy] = useState(false);
    const set = (p: Partial<GroupDraft>) => setD(cur => ({ ...cur, ...p }));
    const dirty = JSON.stringify(d) !== JSON.stringify(start);
    return (
        <div className="group-settings">
            {canEdit && <GroupArtFields group={group} />}
            {canEdit && (
                <form className="groups-form group-settings-section" onSubmit={async e => { e.preventDefault(); setBusy(true); await api.updateGroup(group, d); setBusy(false); }}>
                    <h3>Details</h3>
                    <GroupFields d={d} set={set} lockVisibility={!owner} />
                    <div className="group-settings-actions">
                        <button type="button" className="btn btn-secondary" disabled={!dirty || busy} onClick={() => setD(start)}>Undo changes</button>
                        <button type="submit" className="btn btn-primary" disabled={!dirty || busy || d.name.trim().length < 3}>{busy ? 'Saving…' : 'Save changes'}</button>
                    </div>
                </form>
            )}
            {api.canInGroup(group.id, 'manage_roles') && <div className="group-settings-section"><RolesEditor group={group} /></div>}
            {api.canInGroup(group.id, 'manage_chat') && <div className="group-settings-section"><ChatLink group={group} /></div>}
            {owner && (
                <section className="group-settings-section group-settings-danger">
                    <h3>Archive the group</h3>
                    <p className="groups-help">The group closes: nobody can post or join, and it leaves the list. Nothing is deleted.</p>
                    <button type="button" className="btn btn-danger" onClick={() => api.archiveGroup(group)}>Archive group</button>
                </section>
            )}
        </div>
    );
}

/** The picture (square) and the banner (wide): pick a file, crop it, and it saves at once. */
function GroupArtFields({ group }: { group: Group }) {
    const [busy, setBusy] = useState<'' | 'avatar' | 'banner'>('');
    const pick = (kind: 'avatar' | 'banner') => (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (file.size > 12 * 1024 * 1024) { api.showToast?.('That image is too big to open. Choose one under 12 MB.', 'error'); return; }
        // the crop makes a small file of the right shape; the save checks the size again
        cropThen(file, kind === 'avatar' ? 1 : 4, async cropped => {
            setBusy(kind);
            await api.setGroupArt(group, kind, cropped);
            setBusy('');
        });
    };
    const clear = async (kind: 'avatar' | 'banner') => { setBusy(kind); await api.setGroupArt(group, kind, null); setBusy(''); };
    return (
        <section className="group-settings-section group-art-fields">
            <h3>Picture and banner<HelpTip label="About the picture and banner"><p>They show on the group page, in the group list and in the feed.</p><p>Use a PNG, JPG, WebP or GIF file.</p></HelpTip></h3>
            <div className="group-art-row">
                <div className="group-art-slot">
                    <GroupTile group={group} size="lg" />
                    <div className="group-art-btns">
                        <label className={`btn btn-secondary btn-sm${busy ? ' is-disabled' : ''}`}>
                            <Icon name="photo" size={14} /> {busy === 'avatar' ? 'Saving…' : group.avatar_url ? 'Change picture' : 'Add a picture'}
                            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden disabled={!!busy} onChange={pick('avatar')} />
                        </label>
                        {group.avatar_url && <button type="button" className="btn btn-secondary btn-sm btn-danger-ghost" disabled={!!busy} onClick={() => clear('avatar')}>Remove</button>}
                    </div>
                </div>
                <div className="group-art-slot is-banner">
                    <GroupCover group={group} />
                    <div className="group-art-btns">
                        <label className={`btn btn-secondary btn-sm${busy ? ' is-disabled' : ''}`}>
                            <Icon name="photo" size={14} /> {busy === 'banner' ? 'Saving…' : group.banner_url ? 'Change banner' : 'Add a banner'}
                            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden disabled={!!busy} onChange={pick('banner')} />
                        </label>
                        {group.banner_url && <button type="button" className="btn btn-secondary btn-sm btn-danger-ghost" disabled={!!busy} onClick={() => clear('banner')}>Remove</button>}
                    </div>
                </div>
            </div>
        </section>
    );
}

// ==================== the hub rail ====================

/** "Your groups" beside the feed: shortcuts, and a way in when you have none. */
export function YourGroupsRail() {
    const s = api.groupsState();
    useEffect(() => { api.loadMyMemberships(); api.loadGroupsList(); }, []);
    if (!state.user || !s.list.loaded) return null;
    const groups: Group[] = api.myGroups().slice(0, 6);
    return (
        <section className="feed-rail-card rail-groups">
            <h3>Your groups</h3>
            {groups.length ? groups.map(g => (
                <Link key={g.id} to={`groups/${g.slug}`} className="rail-group">
                    <GroupTile group={g} size="sm" />
                    <span>{g.name}</span>
                </Link>
            )) : <p className="rail-groups-empty">Join groups for the stuff you are into.</p>}
            <Link to="groups" className="link-btn">
                {groups.length ? 'See all groups' : 'Find groups'} <Icon name="arrow-right" size={12} />
            </Link>
        </section>
    );
}
