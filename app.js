/**
 * PokéFlex - Application JavaScript (TCGdex Edition)
 */

(function () {
  "use strict";

  const DEFAULT_POKEMON = "Pikachu";
  const API_BASE_URL = "https://api.tcgdex.net/v2/fr";
  const CARDS_ENDPOINT = API_BASE_URL + "/cards";

  const QUERY_CACHE_PREFIX = "pokeflex_tcgdex_query_";
  const CARD_CACHE_PREFIX = "pokeflex_tcgdex_card_";
  const MAX_DETAIL_CANDIDATES = 24;

  let searchForm;
  let pokemonInput;
  let errorMessage;
  let cardsContainer;
  let cardTemplate;

  document.addEventListener("DOMContentLoaded", function () {
    searchForm = document.getElementById("search-form");
    pokemonInput = document.getElementById("pokemon-input");
    errorMessage = document.getElementById("error-message");
    cardsContainer = document.getElementById("cards-container");
    cardTemplate = document.getElementById("pokemon-card-template");

    if (
      !searchForm ||
      !pokemonInput ||
      !errorMessage ||
      !cardsContainer ||
      !cardTemplate
    ) {
      console.error("PokéFlex: Éléments HTML manquants.");
      return;
    }

    searchForm.addEventListener("submit", handleSearch);

    if (DEFAULT_POKEMON && DEFAULT_POKEMON.trim()) {
      loadDefaultPokemon(DEFAULT_POKEMON.trim());
    }
  });

  async function loadDefaultPokemon(name) {
    try {
      const card = await fetchMainPokemonCard(name);
      createPokemonCard(card);
    } catch (error) {
      console.warn(
        "PokéFlex: Impossible de charger la carte par défaut:",
        error,
      );
    }
  }

  async function handleSearch(event) {
    event.preventDefault();

    const searchValue = pokemonInput.value.trim();
    if (!searchValue) {
      return;
    }

    hideError();

    try {
      const card = await fetchMainPokemonCard(searchValue);
      createPokemonCard(card);
      pokemonInput.value = "";
    } catch (error) {
      showError(error.message);
    }
  }

  async function fetchMainPokemonCard(searchTerm) {
    const queryCacheKey = getQueryCacheKey(searchTerm);
    const cachedCard = getFromCache(queryCacheKey);
    if (cachedCard) {
      return cachedCard;
    }

    const list = await fetchCardList(searchTerm);
    const prioritized = prioritizeBriefResults(list, searchTerm);
    const candidateIds = prioritized
      .slice(0, MAX_DETAIL_CANDIDATES)
      .map(function (card) {
        return card.id;
      })
      .filter(Boolean);

    const details = await Promise.all(
      candidateIds.map(function (id) {
        return fetchCardDetails(id).catch(function () {
          return null;
        });
      }),
    );

    const validDetails = details.filter(Boolean);
    const mainCard = pickMainPokemonCard(validDetails, searchTerm);

    if (!mainCard) {
      throw new Error(
        "Aucune carte Pokémon principale trouvée pour cette recherche.",
      );
    }

    saveToCache(queryCacheKey, mainCard);
    return mainCard;
  }

  async function fetchCardList(name) {
    const url = CARDS_ENDPOINT + "?name=" + encodeURIComponent(name);
    const data = await fetchJson(
      url,
      "Erreur API TCGdex pendant la recherche.",
    );

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error("Aucune carte trouvée. Vérifie l'orthographe.");
    }

    return data;
  }

  async function fetchCardDetails(cardId) {
    const cacheKey = getCardCacheKey(cardId);
    const cached = getFromCache(cacheKey);
    if (cached) {
      return cached;
    }

    const url = CARDS_ENDPOINT + "/" + encodeURIComponent(cardId);
    const data = await fetchJson(
      url,
      "Impossible de récupérer le détail de la carte.",
    );

    saveToCache(cacheKey, data);
    return data;
  }

  async function fetchJson(url, genericErrorMessage) {
    try {
      const response = await fetch(url);

      if (response.status === 404) {
        throw new Error("Carte introuvable.");
      }

      if (!response.ok) {
        throw new Error(genericErrorMessage);
      }

      return await response.json();
    } catch (error) {
      if (error.name === "TypeError") {
        throw new Error("Erreur de connexion. Vérifie ta connexion internet.");
      }
      throw error;
    }
  }

  function pickMainPokemonCard(cards, query) {
    const pokemonCards = cards.filter(isPokemonCard);
    if (!pokemonCards.length) {
      return null;
    }

    return pokemonCards.slice().sort(function (a, b) {
      return scoreDetailedCard(b, query) - scoreDetailedCard(a, query);
    })[0];
  }

  function prioritizeBriefResults(cards, query) {
    return cards.slice().sort(function (a, b) {
      return scoreByName(b && b.name, query) - scoreByName(a && a.name, query);
    });
  }

  function scoreDetailedCard(card, query) {
    let score = scoreByName(card.name, query);
    const stage = normalizeText(card.stage);

    if (isPokemonCard(card)) {
      score += 1000;
    }
    if (stage === "basic") {
      score += 80;
    } else if (stage === "stage1") {
      score += 40;
    } else if (stage === "stage2") {
      score += 20;
    }
    if (Array.isArray(card.dexId) && card.dexId.length > 0) {
      score += 20;
    }
    if (card.hp != null) {
      score += 10;
    }
    if (card.image) {
      score += 5;
    }

    return score;
  }

  function scoreByName(candidateName, query) {
    const name = normalizeText(candidateName);
    const searched = normalizeText(query);

    if (!name || !searched) {
      return 0;
    }

    let score = 0;
    const queryWords = searched.split(" ").filter(Boolean);
    const nameWords = name.split(" ").filter(Boolean);

    if (name === searched) {
      score += 1200;
    } else if (name.indexOf(searched + " ") === 0) {
      score += 500;
    } else if (name.indexOf(searched) >= 0) {
      score += 250;
    }

    if (
      queryWords.length > 0 &&
      queryWords.every(function (word) {
        return name.indexOf(word) >= 0;
      })
    ) {
      score += 120;
    }

    const extraWords = Math.max(0, nameWords.length - queryWords.length);
    score -= extraWords * 25;

    return score;
  }

  function isPokemonCard(card) {
    const category = normalizeText(card && card.category);
    return category.indexOf("pokemon") >= 0;
  }

  function normalizeText(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function getQueryCacheKey(name) {
    return QUERY_CACHE_PREFIX + normalizeText(name).replace(/\s+/g, "_");
  }

  function getCardCacheKey(cardId) {
    return CARD_CACHE_PREFIX + String(cardId || "").toLowerCase();
  }

  function getFromCache(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) {
        return null;
      }
      return JSON.parse(raw);
    } catch (error) {
      console.warn("PokéFlex: Erreur lecture cache:", error.message);
      return null;
    }
  }

  function saveToCache(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (error) {
      console.warn("PokéFlex: Erreur écriture cache:", error.message);
    }
  }

  function createPokemonCard(cardData) {
    const cardClone = cardTemplate.content.cloneNode(true);
    const card = cardClone.querySelector(".card");

    const imageEl = card.querySelector('[data-field="image"]');
    if (imageEl) {
      imageEl.src = cardData.image + "/high.webp" || "";
      imageEl.alt = "Image de " + (cardData.name || "Pokémon");
    }

    const nameEl = card.querySelector('[data-field="name"]');
    if (nameEl) {
      nameEl.textContent = cardData.name || "Inconnu";
    }

    const idEl = card.querySelector('[data-field="id"]');
    if (idEl) {
      idEl.textContent = extractPokemonNumber(cardData);
    }

    const generationEl = card.querySelector('[data-field="generation"]');
    if (generationEl) {
      generationEl.textContent =
        cardData.stage || (cardData.set && cardData.set.name) || "—";
    }

    const typesContainer = card.querySelector('[data-field="types-container"]');
    if (typesContainer) {
      typesContainer.innerHTML = "";

      extractTypes(cardData).forEach(function (typeName) {
        const badge = document.createElement("span");
        badge.className = "type-badge";
        badge.textContent = typeName;
        typesContainer.appendChild(badge);
      });
    }

    const stats = extractStats(cardData);

    const hpEl = card.querySelector('[data-stat="hp"]');
    if (hpEl) hpEl.textContent = stats.hp;

    const attackEl = card.querySelector('[data-stat="attack"]');
    if (attackEl) attackEl.textContent = stats.attack;

    const defenseEl = card.querySelector('[data-stat="defense"]');
    if (defenseEl) defenseEl.textContent = stats.defense;

    const spAttackEl = card.querySelector('[data-stat="special-attack"]');
    if (spAttackEl) spAttackEl.textContent = stats.specialAttack;

    const spDefenseEl = card.querySelector('[data-stat="special-defense"]');
    if (spDefenseEl) spDefenseEl.textContent = stats.specialDefense;

    const speedEl = card.querySelector('[data-stat="speed"]');
    if (speedEl) speedEl.textContent = stats.speed;

    cardsContainer.appendChild(card);
  }

  function extractPokemonNumber(card) {
    if (
      Array.isArray(card.dexId) &&
      card.dexId.length > 0 &&
      card.dexId[0] != null
    ) {
      return String(card.dexId[0]);
    }

    if (card.localId != null) {
      return String(card.localId);
    }

    if (card.id != null) {
      return String(card.id);
    }

    return "—";
  }

  function extractTypes(card) {
    if (Array.isArray(card.types) && card.types.length > 0) {
      return card.types.map(function (typeName) {
        return String(typeName || "Type");
      });
    }

    return ["—"];
  }

  function extractStats(card) {
    const attacks = Array.isArray(card.attacks) ? card.attacks : [];
    const firstAttackDamage = extractAttackDamage(attacks[0]);
    const secondAttackDamage = extractAttackDamage(attacks[1]);
    const weakness = extractTypeValue(card.weaknesses);
    const resistance = extractTypeValue(card.resistances);

    return {
      hp: formatValue(card.hp),
      attack: formatValue(firstAttackDamage),
      defense: formatValue(weakness),
      specialAttack: formatValue(secondAttackDamage),
      specialDefense: formatValue(resistance),
      speed: formatValue(card.retreat),
    };
  }

  function extractAttackDamage(attack) {
    if (!attack || attack.damage == null) {
      return null;
    }

    if (typeof attack.damage === "number") {
      return attack.damage;
    }

    if (typeof attack.damage === "string") {
      const clean = attack.damage.trim();
      if (!clean) {
        return null;
      }
      const numberMatch = clean.match(/\d+/);
      return numberMatch ? Number(numberMatch[0]) : clean;
    }

    return null;
  }

  function extractTypeValue(entries) {
    if (!Array.isArray(entries) || entries.length === 0 || !entries[0]) {
      return null;
    }

    const first = entries[0];
    if (first.type && first.value) {
      return first.type + " " + first.value;
    }

    if (first.value) {
      return first.value;
    }

    if (first.type) {
      return first.type;
    }

    return null;
  }

  function formatValue(value) {
    return value == null || value === "" ? "—" : String(value);
  }

  function showError(message) {
    errorMessage.textContent = message;
    errorMessage.removeAttribute("hidden");
  }

  function hideError() {
    errorMessage.textContent = "";
    errorMessage.setAttribute("hidden", "");
  }
})();
