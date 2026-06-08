/**
 * Fast prefix + substring search using token inverted index.
 * Build once O(n), query O(k) where k = matching tokens.
 */
export class SearchIndex {
  constructor() {
    this.entries = [];
    this.tokenMap = new Map();
  }

  static tokenize(text) {
    return (text || "")
      .toLowerCase()
      .replace(/[^a-z0-9@._-]+/g, " ")
      .split(/\s+/)
      .filter(Boolean);
  }

  build(users) {
    this.entries = users;
    this.tokenMap.clear();
    users.forEach((user, idx) => {
      const blob = [
        user.login,
        user.name,
        user.company,
        user.location,
        user.email,
        user.bio,
        user.blog,
      ].join(" ");
      const tokens = new Set(SearchIndex.tokenize(blob));
      for (const t of tokens) {
        if (!this.tokenMap.has(t)) this.tokenMap.set(t, new Set());
        this.tokenMap.get(t).add(idx);
      }
    });
  }

  search(query) {
    const q = (query || "").trim().toLowerCase();
    if (!q) return this.entries;

    const terms = SearchIndex.tokenize(q);
    if (!terms.length) return this.entries;

    let indices = null;
    for (const term of terms) {
      const hits = this._matchTerm(term);
      if (indices === null) {
        indices = hits;
      } else {
        const next = new Set();
        for (const i of hits) {
          if (indices.has(i)) next.add(i);
        }
        indices = next;
      }
      if (!indices.size) return [];
    }

    return [...indices]
      .sort((a, b) => a - b)
      .map((i) => this.entries[i]);
  }

  _matchTerm(term) {
    const exact = this.tokenMap.get(term);
    if (exact) return new Set(exact);

    const partial = new Set();
    for (const [token, ids] of this.tokenMap) {
      if (token.includes(term) || term.includes(token)) {
        for (const id of ids) partial.add(id);
      }
    }
    return partial;
  }
}
