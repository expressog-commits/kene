import assert from "node:assert/strict";
import test from "node:test";
import {
  exportStockToCsv,
  MAX_CSV_ROWS,
  parseStockCsv,
  STOCK_CSV_TEMPLATE,
} from "../lib/csv";
import {
  digitsOnly,
  phoneDisplay,
  telLink,
  waLink,
} from "../lib/format";
import {
  ABIDJAN_CENTER,
  COMMUNE_COORDS,
  coordsForQuartier,
  effectiveDistanceKm,
  haversineKm,
  mapsDirectionsLink,
} from "../lib/geo";

test("haversineKm et effectiveDistanceKm calculent une distance GPS cohérente", () => {
  assert.equal(haversineKm(ABIDJAN_CENTER, ABIDJAN_CENTER), 0);

  const dist = haversineKm(COMMUNE_COORDS.Plateau, COMMUNE_COORDS.Cocody);
  assert.ok(dist > 4 && dist < 8);

  const item = {
    latitude: COMMUNE_COORDS.Cocody.lat,
    longitude: COMMUNE_COORDS.Cocody.lng,
    distanceKm: 99,
  };
  assert.equal(effectiveDistanceKm(item, null), 99);
  assert.equal(effectiveDistanceKm(item, COMMUNE_COORDS.Plateau), dist);
});

test("coordsForQuartier gère accents, casse et fallback Abidjan", () => {
  assert.deepEqual(coordsForQuartier("adjame"), COMMUNE_COORDS.Adjamé);
  assert.deepEqual(coordsForQuartier("Port-Bouet"), COMMUNE_COORDS["Port-Bouët"]);
  assert.deepEqual(coordsForQuartier("Quartier Inconnu"), ABIDJAN_CENTER);
});

test("mapsDirectionsLink utilise GPS si disponible sinon fallback texte", () => {
  const withGps = mapsDirectionsLink(
    {
      name: "Pharmacie Test",
      address: "Rue 1",
      quartier: "Plateau",
      latitude: 5.3248,
      longitude: -4.0203,
    },
    { lat: 5.35, lng: -4.01 },
  );
  assert.ok(
    withGps.startsWith(
      "https://www.google.com/maps/dir/?api=1&destination=5.3248,-4.0203&origin=5.35,-4.01",
    ),
  );

  const withoutGps = mapsDirectionsLink({
    name: "Pharmacie Test",
    address: "Rue 1",
    quartier: "Plateau",
  });
  assert.ok(
    withoutGps.startsWith("https://www.google.com/maps/search/?api=1&query="),
  );
});

test("parseStockCsv parse le modèle, les séparateurs, les guillemets et valide les bornes", () => {
  const templateResult = parseStockCsv(STOCK_CSV_TEMPLATE);
  assert.equal(templateResult.errors.length, 0);
  assert.equal(templateResult.rows.length, 3);
  assert.equal(templateResult.rows[0].price, 700);
  assert.equal(templateResult.rows[0].quantity, 40);

  const commaCsv = [
    "name,molecule,form,category,price,stock",
    '"Ibuprofène 400 mg, boîte",Ibuprofène,"Boîte de 20",Douleur & fièvre,1000,25',
    "Erreur Prix,Test,Boîte,Digestion,-5,10",
    "Erreur Qté,Test,Boîte,Digestion,500,100000",
  ].join("\n");

  const res = parseStockCsv(commaCsv);
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].name, "Ibuprofène 400 mg, boîte");
  assert.equal(res.errors.length, 2);
});

test("parseStockCsv plafonne l'import à MAX_CSV_ROWS (1000) lignes", () => {
  assert.equal(MAX_CSV_ROWS, 1000);
  const lines = ["nom;prix;quantite"];
  for (let i = 1; i <= MAX_CSV_ROWS + 5; i += 1) {
    lines.push(`Médicament ${i};1000;5`);
  }
  const res = parseStockCsv(lines.join("\n"));
  assert.equal(res.rows.length, MAX_CSV_ROWS);
  assert.ok(res.errors.some((e) => e.includes(String(MAX_CSV_ROWS))));
});

test("exportStockToCsv génère un CSV point-virgule avec échappement des guillemets compatible avec parseStockCsv", () => {
  const csv = exportStockToCsv([
    {
      name: 'Paracétamol "Fort"; 500 mg',
      dci: "Paracétamol",
      form: "Boîte de 20",
      category: "Douleur & fièvre",
      price: 700,
      quantity: 42,
    },
    {
      name: "Amoxicilline 500 mg",
      dci: "Amoxicilline",
      form: "Boîte de 12",
      category: "Antibiotiques",
      price: 2500,
      quantity: 10,
    },
  ]);

  const parsed = parseStockCsv(csv);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].name, 'Paracétamol "Fort"; 500 mg');
  assert.equal(parsed.rows[0].price, 700);
  assert.equal(parsed.rows[0].quantity, 42);
  assert.equal(parsed.rows[1].name, "Amoxicilline 500 mg");
});

test("digitsOnly, phoneDisplay, telLink et waLink gèrent 00225 et neutralisent les entrées malveillantes", () => {
  assert.equal(digitsOnly("07 08 09 10 11"), "2250708091011");
  assert.equal(digitsOnly("+225 07 08 09 10 11"), "2250708091011");
  assert.equal(digitsOnly("00225 07 08 09 10 11"), "2250708091011");
  assert.equal(digitsOnly("0033 6 12 34 56 78"), "33612345678");

  assert.equal(phoneDisplay("0708091011"), "+225 07 08 09 10 11");
  assert.equal(phoneDisplay("+225 07 08 09 10 11"), "+225 07 08 09 10 11");
  assert.equal(phoneDisplay("00225 07 08 09 10 11"), "+225 07 08 09 10 11");
  assert.equal(phoneDisplay("185"), "185");
  assert.equal(phoneDisplay(undefined), "—");

  assert.equal(telLink("+225 07 08 09 10 11"), "tel:+2250708091011");
  assert.equal(telLink("00225 07 08 09 10 11"), "tel:+2250708091011");
  assert.equal(telLink("0708091011"), "tel:+2250708091011");
  assert.equal(telLink("185"), "tel:185");
  assert.equal(telLink("180"), "tel:180");
  assert.equal(telLink(undefined), "tel:185");
  assert.equal(telLink("javascript:alert(1)"), "tel:185");
  assert.equal(telLink("+2250708091011\r\n;ext=evil"), "tel:+2250708091011");

  const wa = waLink("00225 07 08 09 10 11", "Bonjour <script>&?");
  assert.equal(
    wa,
    "https://wa.me/2250708091011?text=Bonjour%20%3Cscript%3E%26%3F",
  );
  const waMalicious = waLink("javascript:alert(1)//002250708091011", "Test");
  assert.equal(waMalicious, "https://wa.me/1002250708091011?text=Test");
  assert.equal(waLink("javascript:alert()//", "Test"), "https://wa.me/?text=Test");
});
