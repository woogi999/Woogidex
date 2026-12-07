// Making a Fakémon: New Fakemon asks for a name, then starts blank or goes on
// to Choose a Pokemon Template, which copies a main-game Pokémon's data in.
// The editor side of both is startNewFakemonEditor / usePokemonTemplate in
// js/features/pokedex.ts.

import { useDeferredValue, useEffect, useState } from 'react';
import { api, state } from '../../core/app.ts';
import { registerDialog, type DialogProps } from '../dialogs.tsx';
import { Modal } from '../components/Modal.tsx';
import { useStore } from '../store.ts';
import { NAME_MAX } from '../../core/data.ts';
import { StartOption, StartStep } from './newEntry.tsx';
import { TypeDropdown } from '../components/editor/fields.tsx';
import { Autocomplete } from '../components/editor/lists.tsx';
import { StatLineInput } from '../components/editor/StatsTab.tsx';
import { Icon } from '../components/Icon.tsx';
import { STAT_KEYS, editForm, form, parseStatLine } from '../../editor/draft.ts';

const ABILITY_MAX = 3;

function NewFakemonDialog({ close }: DialogProps) {
    useStore();
    const [name, setName] = useState('');
    // optional: typing, abilities and stats to start with (a blank start only)
    const [type1, setType1] = useState('');
    const [type2, setType2] = useState('');
    const [abilities, setAbilities] = useState<string[]>([]);
    const [abilityText, setAbilityText] = useState('');
    const [statText, setStatText] = useState('');
    // ability suggestions need the main-game data
    useEffect(() => { if (!state.sdLoaded) api.fetchShowdownData?.(); }, []);
    const addAbility = (abilityName: string) => {
        if (!abilityName || abilities.includes(abilityName) || abilities.length >= ABILITY_MAX) return false;
        setAbilities([...abilities, abilityName]);
        setAbilityText('');
        return true;
    };
    const create = async () => {
        const clean = name.trim();
        if (!clean) { api.showToast('Please enter a Pokemon name first!', 'error'); return; }
        await api.startNewFakemonEditor(clean, null);
        const nums = parseStatLine(statText);
        const stats = { ...form.stats };
        nums?.forEach((n, i) => { stats[STAT_KEYS[i]] = n; });
        if (type1 || type2 || nums) editForm({ type1: type1 || type2, type2: type1 ? type2 : '', stats });
        for (const a of abilities) api.addAbility(a, 'sd');
        if (type1 || type2 || nums || abilities.length) { api.updateBulkComparison?.(); api.updatePreview?.(); }
    };
    const details = (
        <div className="new-fakemon-details">
            <div className="form-row">
                <div className="form-group">
                    <label htmlFor="new-type1-dropdown">Type 1</label>
                    <TypeDropdown id="new-type1" value={type1} placeholder="Select Type" onPick={setType1} />
                </div>
                <div className="form-group">
                    <label htmlFor="new-type2-dropdown">Type 2</label>
                    <TypeDropdown id="new-type2" value={type2} placeholder="None" onPick={setType2} />
                </div>
            </div>
            <div className="form-group">
                <label htmlFor="new-fakemon-ability">Abilities <span className="label-note">(up to {ABILITY_MAX}, more in the editor)</span></label>
                {abilities.length > 0 && (
                    <div className="new-fakemon-abilities">
                        {abilities.map(a => (
                            <span key={a} className="new-fakemon-ability">{a}
                                <button type="button" aria-label={`Remove ${a}`} onClick={() => setAbilities(abilities.filter(x => x !== a))}><Icon name="x" size={12} /></button>
                            </span>
                        ))}
                    </div>
                )}
                {abilities.length < ABILITY_MAX && (
                    <Autocomplete id="new-fakemon-ability" placeholder="Search abilities..." text={abilityText} setText={setAbilityText} suggest={api.abilitySuggestions}
                        onPick={item => addAbility(item.name)} onEnter={t => addAbility(api.findClosestAbility?.(t)?.name || '')} />
                )}
            </div>
            <StatLineInput id="new-fakemon-stats" value={statText} onChange={t => { setStatText(t); return !!parseStatLine(t); }} />
            <p className="new-fakemon-details-note">All optional. They fill in when you start blank. A template brings its own.</p>
        </div>
    );
    return (
        <Modal onClose={close} title="New Fakemon" className="start-modal new-fakemon-modal" labelledBy="new-fakemon-title">
            <StartStep id="new-fakemon-name" label="Name" placeholder="e.g., Flareon" maxLength={NAME_MAX} name={name} setName={setName} onEnter={create} extra={details}>
                <StartOption icon="plus" title="Start blank" note="An empty Fakemon. You fill in everything." primary onClick={create} />
                <StartOption icon="document-duplicate" title="Use a Pokemon as a template" note="Copies its stats, typing, abilities, size and learnset." onClick={() => api.openPokemonTemplateChooser(name)} />
            </StartStep>
        </Modal>
    );
}

const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

function TemplateCard({ p, onPick }: { p: any; onPick: () => void }) {
    const bst = STATS.reduce((sum, k) => sum + (Number(p.stats?.[k]) || 0), 0);
    return (
        <button className="pokemon-template-card" type="button" onClick={onPick}>
            <img className="pokemon-template-sprite" src={api.getPokemonTemplateSprite(p)} alt={p.name} loading="lazy"
                onError={e => (window as any).fallbackPokemonImage?.(e.currentTarget, String(p.name || ''), String(p.baseSpecies || ''))} />
            <span className="pokemon-template-info">
                <span className="pokemon-template-number">#{String(p.num).padStart(3, '0')}</span>
                <span className="pokemon-template-name">{p.name}</span>
                <span className="pokemon-template-meta">
                    {(p.types || []).map((t: string) => <span key={t} className={`type-pill type-${String(t).toLowerCase()}`}>{t}</span>)}
                    <span className="pokemon-template-bst">BST {bst}</span>
                </span>
            </span>
            <span className="pokemon-template-arrow">›</span>
        </button>
    );
}

function PokemonTemplateDialog({ name, close }: DialogProps<{ name?: string }>) {
    useStore();
    const [query, setQuery] = useState('');
    // a thousand-odd cards: typing stays responsive while the list catches up
    const deferred = useDeferredValue(query);
    const entries: any[] = state.sdLoaded ? api.getPokemonTemplateEntries().filter((p: any) => api.templateMatches(p, deferred)) : [];
    return (
        <Modal onClose={close} title="Choose a Pokemon Template" className="pokemon-template-modal" labelledBy="pokemon-template-title">
            <p className="new-fakemon-subtitle">Choose a vanilla Pokémon. Its stats, typing, abilities, dimensions, learnset, and other available data will be copied into your new Fakemon.</p>
            <div className="pokemon-template-controls">
                <input type="text" placeholder="Search Pokemon by name..." autoComplete="off" autoFocus value={query} onChange={e => setQuery(e.target.value)} />
            </div>
            <div className="pokemon-template-status">{deferred.trim() ? `${entries.length} matching Pokemon` : `${entries.length} vanilla Pokemon available`}</div>
            <div className="pokemon-template-list">
                {entries.length
                    ? entries.map(p => <TemplateCard key={p.id} p={p} onPick={() => api.usePokemonTemplate(p.id, { name })} />)
                    : <div className="pokemon-template-empty">No Pokemon match that search.</div>}
            </div>
        </Modal>
    );
}

registerDialog('new-fakemon', NewFakemonDialog);
registerDialog('pokemon-template', PokemonTemplateDialog);
