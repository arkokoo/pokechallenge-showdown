/**
 * Blind Starter POC — Local Guest vs AI Bot Battle Plugin
 *
 * Lives in server/chat-plugins/private/ (gitignored by upstream pokemon-showdown)
 * so upstream rebases never produce merge conflicts.
 */

import { Streams } from '../../../lib';
import type { Chat } from '../../chat';
import type { RoomBattle } from '../../room-battle';

class VirtualBotWorkerStream extends Streams.ObjectReadWriteStream<string> {
	override _write(_msg: string) {
		// Virtual bot consumes server socket messages silently
	}
}

const botWorker: any = {
	id: 99,
	stream: new VirtualBotWorkerStream(),
	process: { connected: true },
};

let botCounter = 0;

function createBotUser(preferredName: string): User {
	botCounter++;
	const socketid = `blindbot-${botCounter}`;
	const connectionid = `99-${socketid}`;
	const connection = new Users.Connection(connectionid, botWorker, socketid, null, '127.0.0.1');
	Users.connections.set(connectionid, connection);

	const user = new Users.User(connection);
	connection.user = user;

	const cleanBase = preferredName.replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 12) || 'Rival';
	const uniqueName = `${cleanBase} ${botCounter}`;
	user.forceRename(uniqueName, false);
	user.isUserBot = true;
	return user;
}

function destroyBotUser(user: User) {
	try {
		if (user.connected) {
			user.disconnectAll();
		}
		for (const conn of user.connections) {
			Users.connections.delete(conn.id);
		}
	} catch {
		// ignore cleanup errors
	}
}

function pickBotChoice(request: any): string | null {
	if (!request || request.wait) return null;

	if (request.teamPreview) {
		return 'default';
	}

	if (request.forceSwitch) {
		const pokemon: any[] = request.side?.pokemon || [];
		const chosen = new Set<number>();
		const parts = (request.forceSwitch as boolean[]).map((mustSwitch: boolean) => {
			if (!mustSwitch) return 'pass';
			for (let idx = 0; idx < pokemon.length; idx++) {
				const slot = idx + 1;
				const mon = pokemon[idx];
				if (!mon.active && !String(mon.condition).endsWith(' fnt') && !chosen.has(slot)) {
					chosen.add(slot);
					return `switch ${slot}`;
				}
			}
			return 'pass';
		});
		return parts.join(', ');
	}

	if (Array.isArray(request.active) && request.active.length > 0) {
		const isDoubles = request.active.length > 1;
		const sidePokemon: any[] = request.side?.pokemon || [];
		const aliveActiveCount = sidePokemon.filter(
			(p: any) => p.active && !String(p.condition).endsWith(' fnt')
		).length;
		let usedGimmick = false;

		const choices = (request.active as any[]).map((active, slotIdx) => {
			const mon = sidePokemon[slotIdx];
			if (!active || (mon && String(mon.condition).endsWith(' fnt'))) {
				return 'pass';
			}

			const moves: any[] = active.moves || [];
			let usable = moves
				.map((m, idx) => ({ m, slot: idx + 1 }))
				.filter(({ m }) => !m.disabled && (m.pp === undefined || m.pp > 0));

			if (isDoubles && aliveActiveCount < 2) {
				const filtered = usable.filter(({ m }) => {
					const dexMove = Dex.moves.get(m.id || m.move);
					const tgt = m.target || dexMove?.target || 'normal';
					return tgt !== 'adjacentAlly';
				});
				if (filtered.length > 0) usable = filtered;
			}

			if (usable.length === 0) {
				return 'move 1';
			}

			// Score moves: prefer damaging moves with some randomness so the AI feels lively
			const scored = usable.map(({ m, slot }) => {
				const dexMove = Dex.moves.get(m.id || m.move);
				const bp = dexMove?.basePower || 0;
				const score = (bp > 0 ? bp : 35) + Math.random() * 45;
				return { m, dexMove, slot, score };
			});
			scored.sort((a, b) => b.score - a.score);

			const picked = scored[0];
			let choice = `move ${picked.slot}`;

			if (isDoubles) {
				const target = picked.m.target || picked.dexMove?.target || 'normal';
				if (target === 'normal' || target === 'any' || target === 'adjacentFoe') {
					choice += Math.random() < 0.5 ? ' +1' : ' +2';
				} else if (target === 'adjacentAlly') {
					choice += slotIdx === 0 ? ' -2' : ' -1';
				} else if (target === 'adjacentAllyOrSelf') {
					choice += ` -${slotIdx + 1}`;
				}
			}

			// Bot respects the 1-gimmick-per-battle rule automatically via Showdown's canMegaEvo / canTerastallize
			if (!usedGimmick) {
				if (active.canMegaEvo) {
					choice += ' mega';
					usedGimmick = true;
				} else if (active.canTerastallize && Math.random() < 0.35) {
					choice += ' terastallize';
					usedGimmick = true;
				}
			}
			return choice;
		});

		return choices.join(', ');
	}

	return 'default';
}

const activeBotBattles = new Map<string, User>();

interface PendingPvpEntry {
	token: string;
	format: string;
	timerSeconds: number;
	p1?: { user: User; team: string; name: string };
	p2?: { user: User; team: string; name: string };
	createdAt: number;
}

const pendingPvpBattles = new Map<string, PendingPvpEntry>();

export const handlers: Chat.HandlerTable = {
	onBattleEnd(battle: RoomBattle) {
		const botUser = activeBotBattles.get(battle.roomid);
		if (botUser) {
			activeBotBattles.delete(battle.roomid);
			setTimeout(() => destroyBotUser(botUser), 2000);
		}
	},
};

export const commands: Chat.ChatCommands = {
	blindpvp(target, _room, user) {
		if (!target) {
			return this.errorReply('Missing JSON payload for /blindpvp');
		}

		let payload: {
			token?: string;
			side?: 'p1' | 'p2';
			format?: string;
			team?: string;
			playerName?: string;
			timerSeconds?: number;
		};

		try {
			payload = JSON.parse(target);
		} catch {
			return this.errorReply('Invalid JSON payload for /blindpvp');
		}

		const token = String(payload.token || '').trim();
		const side = payload.side === 'p2' ? 'p2' : 'p1';
		const team = String(payload.team || '').trim();
		if (!token || !team) {
			return this.errorReply('Both token and team are required for /blindpvp.');
		}

		const formatId = toID(payload.format || 'gen9blinddraftdoubles');
		const format = Dex.formats.get(formatId);
		if (!format.exists) {
			return this.errorReply(`Unknown battle format: ${formatId}`);
		}

		if (!user.named) {
			const cleanName = String(payload.playerName || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 14);
			const suffix = Math.floor(100 + Math.random() * 900);
			user.forceRename(`${cleanName || 'Player'}${suffix}`, false);
		}

		const isUserLive = (u?: User | null): boolean =>
			Boolean(u && u.connected && u.connections && u.connections.length > 0);

		// Clean up expired or dead pending lobbies (> 5 minutes old or both users disconnected)
		const now = Date.now();
		for (const [k, v] of pendingPvpBattles.entries()) {
			const p1Alive = isUserLive(v.p1?.user);
			const p2Alive = isUserLive(v.p2?.user);
			if (now - v.createdAt > 5 * 60 * 1000 || (!p1Alive && !p2Alive)) {
				pendingPvpBattles.delete(k);
			} else {
				if (v.p1 && !p1Alive) delete v.p1;
				if (v.p2 && !p2Alive) delete v.p2;
			}
		}

		const timerSeconds = Math.max(0, Math.min(300, Number(payload.timerSeconds || 0)));

		let entry = pendingPvpBattles.get(token);
		if (!entry) {
			entry = { token, format: format.id, timerSeconds, createdAt: now };
			pendingPvpBattles.set(token, entry);
		} else if (timerSeconds > 0 && entry.timerSeconds === 0) {
			entry.timerSeconds = timerSeconds;
		}

		entry[side] = { user, team, name: String(payload.playerName || user.name) };

		if (!isUserLive(entry.p1?.user) || !isUserLive(entry.p2?.user)) {
			if (entry.p1 && !isUserLive(entry.p1.user)) delete entry.p1;
			if (entry.p2 && !isUserLive(entry.p2.user)) delete entry.p2;
			user.send(`|blindpvpwait|${token}`);
			return;
		}

		// Both players are connected -> create real 2-player Showdown battle!
		pendingPvpBattles.delete(token);

		const p1 = entry.p1;
		const p2 = entry.p2;
		const battleRoom = Rooms.createBattle({
			format: entry.format,
			players: [
				{ user: p1.user, team: p1.team },
				{ user: p2.user, team: p2.team },
			],
			rated: false,
			challengeType: 'challenge',
			allowRenames: true,
		});

		if (!battleRoom || !battleRoom.battle) {
			p1.user.send('|error|Unable to create PvP Blind Draft battle room.');
			p2.user.send('|error|Unable to create PvP Blind Draft battle room.');
			return;
		}

		const battle = battleRoom.battle;
		const turnSec = entry.timerSeconds > 0 ? entry.timerSeconds : 60;
		const totalSec = Math.max(120, turnSec * 3);
		battle.timer.settings.starting = totalSec;
		battle.timer.settings.grace = 0;
		battle.timer.settings.maxPerTurn = turnSec;
		battle.timer.settings.maxFirstTurn = turnSec;
		battle.timer.settings.addPerTurn = Math.min(20, Math.max(10, Math.round(turnSec / 2)));
		battle.timer.settings.timeoutAutoChoose = true;
		for (const pl of battle.players) {
			pl.secondsLeft = totalSec;
			pl.turnSecondsLeft = turnSec;
		}
		if (entry.timerSeconds > 0) {
			battle.timer.start();
		}

		p1.user.send(`|blindbattle|${battleRoom.roomid}|${p2.user.name}|p1`);
		p2.user.send(`|blindbattle|${battleRoom.roomid}|${p1.user.name}|p2`);
	},

	blindbattle(target, _room, user) {
		if (!target) {
			return this.errorReply('Missing JSON payload for /blindbattle');
		}

		let payload: {
			format?: string;
			playerTeam?: string;
			enemyTeam?: string;
			enemyName?: string;
		};

		try {
			payload = JSON.parse(target);
		} catch {
			return this.errorReply('Invalid JSON payload for /blindbattle');
		}

		if (!payload.playerTeam || !payload.enemyTeam) {
			return this.errorReply('Both playerTeam and enemyTeam are required.');
		}

		const formatId = toID(payload.format || 'gen9blinddraft');
		const format = Dex.formats.get(formatId);
		if (!format.exists) {
			return this.errorReply(`Unknown battle format: ${formatId}`);
		}

		// Ensure guest user has a valid trainer name
		if (!user.named) {
			const suffix = Math.floor(1000 + Math.random() * 9000);
			user.forceRename(`Player${suffix}`, false);
		}

		const botUser = createBotUser(payload.enemyName || 'Rival');

		const battleRoom = Rooms.createBattle({
			format: format.id,
			players: [
				{ user, team: payload.playerTeam },
				{ user: botUser, team: payload.enemyTeam },
			],
			rated: false,
			challengeType: 'challenge',
			allowRenames: true,
		});

		if (!battleRoom || !battleRoom.battle) {
			destroyBotUser(botUser);
			return this.errorReply('Unable to create Blind Draft battle room.');
		}

		const battle = battleRoom.battle;
		activeBotBattles.set(battleRoom.roomid, botUser);

		const handleBotMessage = (msg: string) => {
			if (battle.ended) return;
			if (msg.startsWith('|request|')) {
				const raw = msg.slice('|request|'.length).trim();
				if (!raw || raw === 'null') return;
				try {
					const req = JSON.parse(raw);
					const choice = pickBotChoice(req);
					if (choice) {
						setTimeout(() => {
							if (!battle.ended) {
								battle.choose(botUser, `${choice}|${req.rqid || ''}`);
							}
						}, 180);
					}
				} catch {
					setTimeout(() => {
						if (!battle.ended) battle.choose(botUser, 'default');
					}, 180);
				}
			} else if (msg.startsWith('|error|[Invalid choice]')) {
				setTimeout(() => {
					if (!battle.ended) battle.choose(botUser, 'default');
				}, 150);
			}
		};

		// Intercept p2 room messages to drive the local bot automatically
		const origSendRoom = battle.p2.sendRoom.bind(battle.p2);
		battle.p2.sendRoom = (data: string) => {
			origSendRoom(data);
			handleBotMessage(data);
		};

		// Handle any request that may have been queued before the hook attached
		if (battle.p2.request?.request) {
			handleBotMessage(`|request|${battle.p2.request.request}`);
		}

		// Inform client of the created battle room ID
		user.send(`|blindbattle|${battleRoom.roomid}|${botUser.name}`);
	},
};
