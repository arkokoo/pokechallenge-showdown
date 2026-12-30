import type { FormatList } from '../sim/dex-formats';

const blindDraftHooks = {
	onBegin(this: Battle) {
		// 1) Enable Rayquaza-Mega when Rayquaza knows Dragon Ascent (even in Gen 9 mod!)
		// 2) Allow Mega-Stone / Rayquaza-Mega holders to also choose Terastallization on the same turn
		//    (still strictly mutually exclusive: choosing either disables the other for the entire battle).
		for (const side of this.sides) {
			for (const pokemon of side.pokemon) {
				if (
					pokemon.baseSpecies.id === 'rayquaza' &&
					pokemon.baseMoves.includes('dragonascent' as ID) &&
					!pokemon.getItem().zMove
				) {
					pokemon.canMegaEvo = 'Rayquaza-Mega';
				}
				if (pokemon.canMegaEvo && !pokemon.canTerastallize && pokemon.teraType) {
					pokemon.canTerastallize = pokemon.teraType;
				}
			}
		}
	},
	onAfterFaintPriority: 1,
	onAfterFaint(this: Battle, _length: number, _target: Pokemon, source: Pokemon, effect: Effect) {
		// Classic Ash-Greninja Battle Bond transformation (Greninja-Bond -> Greninja-Ash on KO!)
		// Runs at priority 1 before Gen 9 Battle Bond's +1/+1/+1 boost (which checks source.bondTriggered).
		if (
			effect?.effectType === 'Move' &&
			source &&
			source.species.id === 'greninjabond' &&
			source.hasAbility('battlebond') &&
			!source.bondTriggered &&
			source.hp &&
			!source.transformed &&
			source.side.foePokemonLeft()
		) {
			source.bondTriggered = true;
			this.add('-activate', source, 'ability: Battle Bond');
			source.formeChange('Greninja-Ash', this.dex.abilities.get('battlebond'), true);
			source.formeRegression = true;
		}
	},
	onAfterMega(this: Battle, pokemon: Pokemon) {
		// 1 Gimmick per Battle: Mega Evolution disables Terastallization for the entire side
		for (const ally of pokemon.side.pokemon) {
			ally.canTerastallize = null;
		}
	},
	onAfterTerastallization(this: Battle, pokemon: Pokemon) {
		// 1 Gimmick per Battle: Terastallization disables Mega Evolution for the entire side
		for (const ally of pokemon.side.pokemon) {
			ally.canMegaEvo = false;
		}
	},
};

export const Formats: FormatList = [
	{
		section: 'Blind Starter POC',
	},
	{
		name: '[Gen 9] Blind Draft',
		mod: 'gen9',
		searchShow: false,
		challengeShow: true,
		debug: true,
		battle: { trunc: Math.trunc },
		ruleset: ['HP Percentage Mod', 'Cancel Mod', 'Max Level = 100', 'Species Clause'],
		...blindDraftHooks,
	},
	{
		name: '[Gen 9] Blind Draft Doubles',
		mod: 'gen9',
		gameType: 'doubles',
		searchShow: false,
		challengeShow: true,
		debug: true,
		battle: { trunc: Math.trunc },
		ruleset: ['HP Percentage Mod', 'Cancel Mod', 'Max Level = 100', 'Species Clause'],
		...blindDraftHooks,
	},
];
