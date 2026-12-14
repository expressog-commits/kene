import assert from "node:assert/strict";
import test from "node:test";
import {
  dutyPharmacies,
  findAlternativeMedicines,
  isOpen,
  matchMedicinesFromText,
  popularMedicines,
  priceRange,
  publicPharmacies,
  searchMedicine,
  searchMedicineList,
  type SearchFilters,
} from "../lib/engine";
import { seedState } from "../lib/seed";

const DEFAULT_FILTERS: SearchFilters = {
  quartier: "Tous",
  onlyOpen: false,
  onlyDuty: false,
  onlyInStock: false,
  sort: "distance",
};

test("publicPharmacies exclut les officines en attente ou suspendues", () => {
  const state = seedState();
  const visible = publicPharmacies(state);
  assert.equal(visible.length, 7);
  assert.ok(visible.every((p) => p.verificationStatus === "verified"));
  assert.equal(
    visible.some((p) => p.id === "ph_koumassi"),
    false,
  );
});

test("searchMedicine recherche multi-mots NFD et filtre les officines non vérifiées", () => {
  const state = seedState();
  // Ajoute du stock dans l'officine en attente (Koumassi) pour vérifier l'exclusion.
  state.stock.push({
    pharmacyId: "ph_koumassi",
    medicineId: "med_cetirizine",
    price: 900,
    quantity: 50,
    updatedAt: new Date().toISOString(),
  });

  const rows = searchMedicine(state, "cetirizine comprimes", {
    ...DEFAULT_FILTERS,
    onlyInStock: true,
    sort: "price",
  });

  assert.ok(rows.length > 0);
  assert.ok(rows.every((row) => row.pharmacy.verificationStatus === "verified"));
  assert.equal(
    rows.some((row) => row.pharmacy.id === "ph_koumassi"),
    false,
  );
  assert.ok(rows.every((row) => row.level !== "out"));
});

test("searchMedicine trie par distance GPS quand userLocation est fournie", () => {
  const state = seedState();
  const cocodyCenter = { lat: 5.388, lng: -3.988 };

  const rows = searchMedicine(
    state,
    "paracetamol 500",
    { ...DEFAULT_FILTERS, onlyInStock: true, sort: "distance" },
    cocodyCenter,
  );

  assert.ok(rows.length >= 2);
  assert.equal(rows[0].pharmacy.id, "ph_cocody");
  for (let i = 1; i < rows.length; i += 1) {
    if (rows[i - 1].level === rows[i].level) {
      assert.ok(rows[i - 1].distanceKm <= rows[i].distanceKm);
    }
  }
});

test("searchMedicineList classe les officines complètes en tête et déduplique les IDs", () => {
  const state = seedState();
  const results = searchMedicineList(
    state,
    ["med_paracetamol", "med_amoxicilline", "med_paracetamol"],
    { ...DEFAULT_FILTERS, onlyInStock: true, sort: "price" },
  );

  assert.ok(results.length > 0);
  assert.ok(results.every((r) => r.totalRequested === 2));
  assert.ok(results.every((r) => r.availableCount > 0));
  assert.ok(results.every((r) => r.pharmacy.verificationStatus === "verified"));

  const firstIncompleteIndex = results.findIndex((r) => !r.complete);
  if (firstIncompleteIndex !== -1) {
    assert.ok(results.slice(firstIncompleteIndex).every((r) => !r.complete));
  }
});

test("dutyPharmacies ne retourne que les officines de garde vérifiées", () => {
  const state = seedState();
  const koumassi = state.pharmacies.find((p) => p.id === "ph_koumassi");
  assert.ok(koumassi);
  koumassi.onDuty = true;

  const duty = dutyPharmacies(state, { query: "amoxicilline" });
  assert.ok(duty.length >= 1);
  assert.ok(duty.every((item) => item.pharmacy.onDuty));
  assert.ok(duty.every((item) => item.pharmacy.verificationStatus === "verified"));
  assert.equal(
    duty.some((item) => item.pharmacy.id === "ph_koumassi"),
    false,
  );
  assert.ok(duty.every((item) => item.matchingMedicines.length > 0));
});

test("priceRange et popularMedicines ignorent les officines non vérifiées", () => {
  const state = seedState();
  const before = priceRange(state, "med_salbutamol");

  state.stock = state.stock.filter((s) => s.pharmacyId === "ph_koumassi");
  state.stock.push({
    pharmacyId: "ph_koumassi",
    medicineId: "med_salbutamol",
    price: 100,
    quantity: 10,
    updatedAt: new Date().toISOString(),
  });

  const onlyPending = priceRange(state, "med_salbutamol");
  assert.equal(onlyPending.count, 0);
  assert.equal(onlyPending.min, 0);
  assert.ok(before.count >= 0);

  const popular = popularMedicines(state, 5);
  assert.equal(popular.length, 5);
});

test("matchMedicinesFromText reconnaît une ordonnance multi-lignes avec marques ivoiriennes", () => {
  const state = seedState();
  const text = [
    "1. DOLIPRANE 500 mg - 1 cp matin midi soir",
    "2. CLAMOXYL 500 - 1 gelule x2/j",
    "3. COARTEM 20/120",
    "4. SPASFON 80 mg",
  ].join("\n");

  const matched = matchMedicinesFromText(state, text);
  assert.deepEqual(
    matched.map((medicine) => medicine.id),
    ["med_paracetamol", "med_amoxicilline", "med_act", "med_phloroglucinol"],
  );
});

test("matchMedicinesFromText privilégie le paracétamol pédiatrique quand un marqueur sirop/enfant est présent", () => {
  const state = seedState();
  const matched = matchMedicinesFromText(
    state,
    "Doliprane sirop enfant 1 flacon\nOrasel SRO 3 sachets",
  );
  const ids = matched.map((medicine) => medicine.id);

  assert.ok(ids.includes("med_paracetamol_siro"));
  assert.ok(ids.includes("med_sro"));
  assert.equal(ids.includes("med_paracetamol"), false);
});

test("matchMedicinesFromText tolère les fautes OCR et ignore un texte hors-sujet", () => {
  const state = seedState();
  const matched = matchMedicinesFromText(
    state,
    "D0LIPRANE 500mg\nVENT0LINE inhalateur\nMOPRAL 20mg",
  );
  assert.deepEqual(
    matched.map((medicine) => medicine.id),
    ["med_paracetamol", "med_salbutamol", "med_omeprazole"],
  );

  const unrelated = matchMedicinesFromText(
    state,
    "Cabinet Médical Cocody - Dr Kouassi - Repos 3 jours",
  );
  assert.deepEqual(unrelated, []);
});

test("searchMedicine tolère les fautes de frappe courantes", () => {
  const state = seedState();
  const paracetamolRows = searchMedicine(state, "paracetamole", {
    ...DEFAULT_FILTERS,
    onlyInStock: true,
  });
  assert.ok(paracetamolRows.length > 0);
  assert.ok(
    paracetamolRows.some((row) => row.medicine.id === "med_paracetamol"),
  );

  const amoxRows = searchMedicine(state, "amoxiciline", {
    ...DEFAULT_FILTERS,
    onlyInStock: true,
  });
  assert.ok(amoxRows.length > 0);
  assert.ok(amoxRows.some((row) => row.medicine.id === "med_amoxicilline"));

  const ventolinRows = searchMedicine(state, "ventolin", {
    ...DEFAULT_FILTERS,
    onlyInStock: true,
  });
  assert.ok(ventolinRows.length > 0);
  assert.ok(ventolinRows.some((row) => row.medicine.id === "med_salbutamol"));
});

test("findAlternativeMedicines retourne les alternatives en stock dans la même officine triées par DCI puis prix", () => {
  const state = seedState();
  const pharmacyId = "ph_rondpoint";
  state.stock = state.stock.filter((item) => item.pharmacyId !== pharmacyId);
  state.stock.push(
    {
      pharmacyId,
      medicineId: "med_paracetamol",
      price: 700,
      quantity: 0,
      updatedAt: new Date().toISOString(),
    },
    {
      pharmacyId,
      medicineId: "med_ibuprofene",
      price: 900,
      quantity: 10,
      updatedAt: new Date().toISOString(),
    },
    {
      pharmacyId,
      medicineId: "med_paracetamol_1000",
      price: 1200,
      quantity: 8,
      updatedAt: new Date().toISOString(),
    },
    {
      pharmacyId,
      medicineId: "med_paracetamol_siro",
      price: 1500,
      quantity: 4,
      updatedAt: new Date().toISOString(),
    },
    {
      pharmacyId,
      medicineId: "med_nifluril",
      price: 2500,
      quantity: 0,
      updatedAt: new Date().toISOString(),
    },
    {
      pharmacyId,
      medicineId: "med_smecta",
      price: 500,
      quantity: 20,
      updatedAt: new Date().toISOString(),
    },
  );

  const alternatives = findAlternativeMedicines(
    state,
    "med_paracetamol",
    pharmacyId,
    3,
  );
  assert.deepEqual(
    alternatives.map((entry) => entry.medicine.id),
    ["med_paracetamol_1000", "med_paracetamol_siro", "med_ibuprofene"],
  );
  assert.ok(alternatives.every((entry) => entry.stock.quantity > 0));
});

test("isOpen évalue les horaires en UTC+0 (heure d'Abidjan) indépendamment du fuseau local", () => {
  const state = seedState();
  const basePharmacy = {
    ...state.pharmacies[0],
    onDuty: false,
    openFrom: 8,
    openTo: 20,
  };

  assert.equal(isOpen(basePharmacy, new Date("2026-06-15T07:59:00.000Z")), false);
  assert.equal(isOpen(basePharmacy, new Date("2026-06-15T08:00:00.000Z")), true);
  assert.equal(isOpen(basePharmacy, new Date("2026-06-15T19:59:00.000Z")), true);
  assert.equal(isOpen(basePharmacy, new Date("2026-06-15T20:00:00.000Z")), false);

  // 10:00+03:00 équivaut à 07:00 UTC (fermé), 10:00+02:00 équivaut à 08:00 UTC (ouvert)
  assert.equal(isOpen(basePharmacy, new Date("2026-06-15T10:00:00+03:00")), false);
  assert.equal(isOpen(basePharmacy, new Date("2026-06-15T10:00:00+02:00")), true);

  assert.equal(
    isOpen({ ...basePharmacy, onDuty: true }, new Date("2026-06-15T03:00:00.000Z")),
    true,
  );
  assert.equal(
    isOpen({ ...basePharmacy, openTo: 24 }, new Date("2026-06-15T23:30:00.000Z")),
    true,
  );
  assert.equal(
    isOpen({ ...basePharmacy, openTo: 24 }, new Date("2026-06-15T06:00:00.000Z")),
    false,
  );
});
