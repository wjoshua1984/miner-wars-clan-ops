/**
 * Clan Roster Extraction & Rename-Pairing Helpers
 */

function isConfiguredClanMatch(cId, cName, configuredId, configuredName) {
    if (configuredId && cId !== undefined && cId !== null && String(cId) === String(configuredId)) return true;
    const cleanTarget = String(configuredName || '').trim().toLowerCase();
    const cleanCand = String(cName || '').trim().toLowerCase();
    if (cleanTarget && cleanCand && (cleanCand === cleanTarget || cleanCand.includes(cleanTarget))) return true;
    return false;
}

function extractMembersFromClanDataCore(data, { clanId = '', clanName = '' } = {}) {
    if (!data || typeof data !== 'object') return [];
    const root = data.data || data;
    const clanObj = root.clan || root;

    const cId = clanObj.id ?? clanObj.clanId ?? root.clanId;
    const cName = clanObj.name ?? clanObj.clanName ?? root.clanName ?? '';
    const isIdMatch = isConfiguredClanMatch(cId, cName, clanId, clanName);
    const isNameMatch = typeof cName === 'string' && /finding\s*freedom/i.test(cName);

    if (!isIdMatch && !isNameMatch) {
        return [];
    }

    const candidates = [
        clanObj.members, clanObj.clanMembers, clanObj.users, clanObj.clanUsers, clanObj.participants, clanObj.items,
        root.members, root.clanMembers, root.users, root.clanUsers, root.participants, root.items
    ];
    for (const c of candidates) {
        if (Array.isArray(c) && c.length > 0 && c.length <= 35) {
            return c;
        }
    }
    return [];
}

function pairRosterRenames(departedList, joinedList) {
    const renames = [];
    if (!Array.isArray(departedList) || !Array.isArray(joinedList) || !departedList.length || !joinedList.length) {
        return renames;
    }
    for (let i = departedList.length - 1; i >= 0; i--) {
        const dm = departedList[i];
        const dmPow = dm.power || 0;
        const tol = Math.max(0.5, dmPow * 0.05);
        const matches = joinedList.filter(nm => Math.abs((nm.power || 0) - dmPow) <= tol);
        if (matches.length === 1) {
            const nm = matches[0];
            const jIdx = joinedList.indexOf(nm);
            renames.push({ oldName: dm.name, newName: nm.name, power: nm.power || dmPow, efficiency: nm.efficiency });
            departedList.splice(i, 1);
            joinedList.splice(jIdx, 1);
        }
    }
    return renames;
}

module.exports = {
    isConfiguredClanMatch,
    extractMembersFromClanDataCore,
    pairRosterRenames
};
