# Stan projektu (przekazanie sesji, 2026-10-26 po publikacji 1.0.1)

## 2.0: gangsterska wersja, próba, cztery zlecenia (gałąź claude/bielany-2 z faza-5, od 2026-12-22)
- Decyzje autora z 2026-12-22: wygląd „brudno” (wariant B), strzelanie od razu, adres dopiero po próbach; do tego
  „zoptymalizuj grę” i „ulepsz jej grafikę, żeby była bardziej szczegółowa”. Koncepcja: https://claude.ai/artifact/4jC2eBFypxT6Jt5R51wAze
- Próba: https://claude.ai/artifact/LYMRD4iJsxUEBsFmtjAzZe (prywatny artefakt). Po niej autor decyduje: rozwijamy albo kosz.
- 2.0 jest domyślna na tej gałęzi; wersja 1.1 pod ?v1, bez zmian w działaniu. ?jakosc=niska / wysoka zamiast wyboru
  po urządzeniu (js/quality.js; telefony dostają niską).
- Po pierwszym graniu autora (22.12: „Popraw detekcję kolizji. Za mało znaczników sytuacji. Trzeba dodać głosy, bo nie ma
  czasu czytać. Framerate zbyt często dropuje. Otoczenie jest puste.”) druga wersja próby, wszystko niżej już z nią.
- Kod: js/gang/ — index.js zlecenie, rules.js zasady i liczby, drive.js jazda, solids.js w co się uderza (pnie, słupy, auta,
  rzeczy łamliwe, kamera), patrol.js pościg, people.js ludzie i broń, sight.js linia wzroku i kuli, voices.js głosy,
  pilot.js zakręty na trasie (jedno źródło dla głosu i strzałki), markers.js znaczniki, hud.js paski, dressing.js i places.js
  rzeczy dzielnicy, life.js ludzie i zwierzęta na chodnikach, car-model.js, fx.js, sounds.js; css/gang.css.
  Testy: gang, voices, solids, markers, governor, life. controllers.js: tylko dwa dodatkowe eksporty.
- Głosy: glosy/*.mp4 (152 kwestie, lista.json; ElevenLabs v4 przez Higgsfield), test pilnuje zgodności nagrania z tekstem.
  Zmiana tekstu kwestii = nowe nagranie. Oryginały i obróbka: ~/skan-dane/bielany-2-glosy na MacBooku.
- Nowa rzecz na ulicy: model w places.js + SEEN + solid() z bryłą taką, jak to, co widać; łamliwa dostaje soft i prop.
  Zasady taniego rysowania: komentarz na początku js/scene-culling.js.
- Wygląd: preset „brud” w lighting.js i post-processing.js, GANG w materiałach (tsl-materials.js, buildings.js, trees.js...).
- Szybkość: ziemia pocięta na kwadraty, małe siatki spawane, sceneria w regionach 600 m, cienie drobiazgów tylko blisko,
  js/governor.js obniża jakość obrazu, gdy klatki się spóźniają (?gov=off wyłącza, ?gov=N trzyma stopień).
  Jazda botem 75 s, 1280×800, MacBook M4, 22.12: klatek ponad 25 ms było 866 z 3413 (w tłoku na Macu), jest 13 z ok. 4470
  (2 biegi w ciszy, przed ostatnią zmianą krzaków i kolizji). Końcowa wersja niezmierzona w ciszy.
- Trzecia wersja po graniu autora na iPhonie (22.12, obraz działa, 60 kl./s): gałka (W) trzyma prędkość ruchu 52 km/h, gaz to
  osobny przycisk (Shift), pieszo ten sam przycisk to bieg; do wzięcia jest każde auto: z ruchu, zaparkowane (Gang.hotwire) i
  własne porzucone (Gang.goBack); strzałki na jezdni usunięte; ekran na jednej siatce (hud.js): pasek zadania z zegarem, stan,
  mapa, cztery przyciski w stałych rogach. Klatki pokazuje ekran końcowy albo ?fps.
- Krok 1 planu (autor 22.12: „Tak, zaczynaj dług u Ryśka i «Cudzy wóz»”): zlecenia są w js/gang/jobs.js (jedno zlecenie =
  jeden obiekt: karty, cel, przebieg, zadanie na pasku, zapłata), liczby w rules.js (JOB, JOB2), dług w js/gang/debt.js
  (4000 zł na start, zapłata go zmniejsza, porażka dolicza 100 zł, localStorage „bielany2-dlug”; w artefakcie na claude.ai
  pamięć tylko do zamknięcia strony). Rzeczy zleceń stoją na stałych współrzędnych, a kept() nie wpuszcza tam niczego.
  „Cudzy wóz”: auto spod bloku do garażu na Barcickiej, właściciel dzwoni po policję, każda rysa kosztuje, poniżej 35% złom.
- Nawigacja w 2.0 nie prowadzi pod prąd (gps-route.js, against), a lekka rzecz (słupek, latarnia), o którą auto opiera się
  z gazem pół sekundy, ustępuje: inaczej można było utknąć w ciasnym miejscu na dobre.
- Krok 2 planu (autor 23.12: „rób krok 2 «Bagażnik»”): trzecie zlecenie nocą, spod bloków przy Wólczyńskiej na koniec ul. Wygon
  pod Lasem Młocińskim (4,1 km, 370 s). Pasek Hałas (rules.js Trunk): budzą go uderzenia, poślizg i długa cisza, spokojna jazda
  usypia; w miejscu strzału jest radio (7,5 s zagłuszania, co 17 s). Za długo głośno = telefon na policję. Dwa patrole stoją
  przy drodze (patrol.js stand / wake): ruszają, gdy w zasięgu 42 m jedzie się ponad 63 km/h, głośno albo po stłuczce. Każdy
  siniak 40 zł. Na końcu wychodzi klient, nie porwany. Testy: tests/noc.test.mjs.
- Miasto wczytuje się po kawałku na porę dnia (js/gang/worlds.js: dzień = zlecenia 1 i 2, noc = 3); przejście między nimi
  przeładowuje stronę z numerem zlecenia i długiem w adresie (#zl=3&dlug=...), które gra po odczytaniu usuwa. Dzięki temu noc
  zajmuje w silniku Safari tyle pamięci co dzień (ok. 1,0 GB). NIGHT i WORLD: js/quality.js.
- Noc: preset „noc” (lighting.js, post-processing.js), okna w buildings.js, latarnie w js/gang/night.js (głowica i plama na
  ziemi przy każdej, prawdziwe światło tylko przy 9 najbliższych, na telefonie 5), mniej aut i ludzi (traffic.js, life.js).
- Błędy mapy znalezione przy tym kroku: przejazd pod Pułkową (-714,-2170) jest nieprzejezdny, bo wiadukt leży za nisko (noc
  omija go: worlds.js closed; w 1.1 nadal tak jest); plac i litery przed Galerią Młociny leżą na jezdni (2.0 ich nie stawia,
  1.1 bez zmian).
- Krok 3 planu (autor 23.12: „Zlecam”): czwarte zlecenie „Ogon”, mglisty poranek, ze Słodowca na Piaski (ok. 2 km, 290 s).
  Nic nie wozisz: masz wrócić do domu sam. Czarne auto (js/gang/tail.js, jazda patroli z patrol.js) najpierw trzyma się 24-38 m
  za graczem, pojawia się po ok. 20% drogi, po 38 s widoczności, po strzale albo blisko domu rusza na niego; za połową drogi czeka drugie (zawsze jedno naraz, wolniejsze od gracza na prostej: 86 km/h). Pasek Ogon
  (rules.js Trail): rośnie, gdy cię widzą, spada poza ich wzrokiem, szybciej na postoju; przesiadka, gdy nie patrzą, zbija go
  prawie do zera; gdy stoją bliżej niż 22 m, nie spada; po zgubieniu przez 6 s nie poznają gracza. Dom z nimi na oczach (40 m) = porażka. Trzeci kawałek miasta: worlds.js „poranek”, preset „mgla”.
  Testy: tests/ogon.test.mjs.
- Nawigacja (autor 23.12, z iPhone'a: „mapa pokazuje punkt w punkcie prostym… normalną nawigację, a lektora wyłączyć”): mapa
  w rogu liczyła własną trasę (tylko zgodnie z kierunkiem ruchu) i gdy jej nie było, kreśliła prostą do celu; nocą na telefonie prawie wszędzie.
  Teraz jedna trasa (js/gang/pilot.js) dla paska i mapy; mapa 2.0 to js/gang/nav-map.js: kierunek jazdy w górę, biała strzałka na
  najbliższym skręcie, w pasku nazwa ulicy. Lektor skrętów usunięty z kodu i z glosy/ (6 nagrań). findRoute ma facing: po minięciu
  skrętu prowadzi dalej, zawraca, gdy to dużo krócej. Mapa 1.1 bez zmian.
- Dalej, każdy krok za słowem autora: 4 „Most”, 5 przygotowanie do pokazania.
- Dźwięk na telefonie: js/gang/loud.js (gra także przy wyciszonym dzwonku; po przerwaniu wraca przy pierwszym dotknięciu;
  wyłącznik na ekranie startowym). Na prawdziwym iPhonie jeszcze niesprawdzone.
- iPhone, czarny ekran (22.12, zrzuty autora): Safari traciło kartę przy pierwszej zmianie rozmiaru obrazu, bo
  storeMultisampledColorBuffer = false (bufory ulotne) psuje się w WebKit 27.2; w main.js wyłączone dla WebKit. Ten sam
  zapis jest w 1.1 na bielany.zbigniew.ai (tam pada przy obrocie telefonu lub zmianie rozmiaru okna; nie poprawione).
- js/world-cut.js: 2.0 buduje tylko okolicę trasy (telefon 800 m, komputer 1400 m zapasu); musi być pierwszym importem
  main.js. Pamięć strony w Safari: szczyt 3,1 GB -> ok. 0,8-0,9 GB. js/rescue.js: utrata obrazu = komunikat i lżejsza wersja (#lekko).
- Testować w silniku Safari, nie tylko w Chromium: okno WKWebView w ~/skan-dane/bielany-2-robocze/wk (wk.swift, petla.sh,
  bieg.sh). Symulator iPhone'a nie ma WebGPU.
- three.js: npm 0.187.0 zamiast przypiętego commita (ta sama gałąź kodu, pierwsze wydanie po nim).
- Nie sprawdzone: prawdziwy telefon, brzmienie głosów (nikt nie słuchał), Windows, Safari, gra człowieka w tej wersji.
- Dziennik gry zapisuje się tylko w przeglądarce (localStorage „bielany2-log”); licznik na serwerze po decyzji o adresie.
- W grze nie ma burmistrza, czatu ani gry z innymi. Ludzie i gangi zmyśleni, „GTA” i „Driver” nie padają.

## Faza 5 (gałąź faza-5 z main, plan docs/plan-fazy-5.md)
- Krok 5.0: plan napisany 2026-10-26, czeka na akceptację i 7 decyzji. Ceny Cloudflare Durable Objects sprawdzone
  (strona z 18.10.2026). Porządki z backlogu (NYC, błąd GPU) zrobione i opublikowane jako 1.0.1.
- Plan zaakceptowany ze wszystkimi decyzjami. 5.1 zrobiony (do sprawdzenia): worker-gracze/ (index.js Worker, lobby.js,
  room.js + room-core.js pokój z uśpieniem WebSocketów, names.js imiona, config.js limity), umowa docs/api-gracze.md,
  lokalnie `sh tools/gracze-dev.sh` (port 8789), boty `node tools/boty.mjs N [--pokoj 1]`. Worker nie jest wdrożony
  (wdrożenie w 5.7, na polecenie autora; sekret TURNSTILE_SECRET dla bielany-gracze wpisze autor).
- 5.1 zaakceptowany. 5.2 zrobiony (do sprawdzenia): js/multiplayer-net.js (klient, Track, SendPolicy; testy
  tests/multiplayer.test.mjs), js/multiplayer.js (RemotePlayers: modele z ruchu ulicznego, imiona w #player-names),
  kropki w city-map.js (opcja getOthers), podpięcie w main.js (start po pierwszej klatce, update po kamerze).
  Lokalnie: serwer `sh tools/gracze-dev.sh`, boty `node tools/boty.mjs 19 --blisko 400`, gra http://localhost:8080/?pokoj=test.
- 5.2 zaakceptowany. 5.3 zrobiony (do sprawdzenia): aplikacja Gracze w js/phone.js (opcja players z main.js),
  „Nawiguj” za graczem (followWaypoint w main.js), wiadomość „imie” (serwer i klient), przełącznik w localStorage
  (bielany-gracze-on). Serwer graczy lokalnie na porcie 8789 (8788 zajmuje tools/fake-czat.mjs dla czatu).
- 5.3 zaakceptowany. 5.4 zrobiony (do sprawdzenia): js/gestures.js (koło pod T), GESTURES w multiplayer-net.js,
  dymki i klakson innych w multiplayer.js (audioSystem.honk z obiektem pozycji), wiadomość „k” na serwerze.
  Pomysł autora: czat tekstowy między graczami w telefonie (backlog, zmienia decyzję „bez wolnego czatu”, do decyzji).
- 5.4 zaakceptowany; decyzja 8: czat graczy z moderacją jako krok 5.6b. 5.5 zrobiony (do sprawdzenia): js/shared-taxi.js
  (oba role), worker-gracze/src/rides.js (sędzia kursów), tryb „passenger” (nie rysowany), Gracze → Taksówka,
  kursy w Zleceniach (jobs), boty --taksowkarz / --pasazer. Taksówka komputerowa po 60 s = szybki przejazd (teleport).
- 5.5 zaakceptowany. 5.6 zrobiony (do sprawdzenia): js/shared-calls.js, worker-gracze/src/events.js, firefighter.js
  (offerAt, take, setSharedProgress, onWork; bez odrastania ognia przy wspólnej akcji), dostawca Służb w main.js łączy
  wspólne akcje ze zwykłymi wezwaniami. Bot --strazak. Następny: 5.6b czat graczy z moderacją, potem 5.7 publikacja 1.1.
- 5.6 zaakceptowany. 5.6b zrobiony (do sprawdzenia): worker-gracze/src/filter.js i talk.js, rozmowy w
  multiplayer-net.js (talkLog, mute, report), dymki w multiplayer.js, aplikacja Rozmowy w phone.js. Boty: --rozmowy.
  Następny: 5.7 publikacja 1.1 (wdrożenie Workera bielany-gracze i strony tylko na polecenie autora; autor wpisuje
  sekret TURNSTILE_SECRET dla bielany-gracze).
- 5.6b zaakceptowany. 5.7 zrobiony: 1.1 opublikowana (strona 974f857), Worker bielany-gracze na Cloudflare (sekrety:
  TURNSTILE_SECRET wpisany przez autora, BOTS_KEY z pliku worker-gracze/.bots-key, ignorowanego przez git). Wdrożenie
  Workera: `npx --yes wrangler@3.114.15 deploy --config <repo>/worker-gracze/wrangler.toml` z katalogu scratchpad,
  tylko na polecenie autora. Wyłącznik: GRACZE_OFF (docs/api-gracze.md). Boty na serwerze:
  `node tools/boty.mjs 20 --adres wss://bielany.zbigniew.ai/api/gracze --klucz worker-gracze/.bots-key` (pokój testowy).
  Trwa 5.8: Test 1.1 (docs/test-1.1.md) robi autor z drugą osobą; na sygnał „boty” puścić 20 botów w pokoju testowym
  na serwerze (komenda wyżej, z --blisko 400). Po zaliczeniu: bramka Fazy 5, scalenie faza-5 do main.
- Testy: 239 zielonych.

## Faza 4 (gałąź faza-4, plan docs/plan-fazy-4.md) — dla nowej sesji
- Zrobione i sprawdzone: 4.1 Worker z bezpiecznikami, 4.2 aplikacja Czat, 4.3 baza przewodnika, 4.4 przewodnik na
  Haiku 5.5, 4.5 publikacja (0.7), 4.7–4.8 postać „Burmistrz Bielan” na Sonnet 5.5 (decyzja 8: bez zgody urzędu, bez
  imienia i nazwiska, bez patronatu; opublikowana jako 0.8, strona e2c8ab9), 4.9 wersja dla urzędu (?urzad).
- 4.6 pismo do urzędu: szkic scalony (docs/pismo-urzad-czat.md), niewysłany; autor wróci do niego (adresat, podpis).
- 4.10 patronat: pominięty decyzją autora. Trwa 4.11: docs/test-1.8b.md przepisany na „Test 1.0” (skarpa, Most
  Północny, czat w trakcie jazdy, ?czat=off), ceny modeli sprawdzone (Sonnet 5.5: odczyt z pamięci 0,10 USD).
  Decyzje z 2026-10-26: test robi autor; ten sam test zamyka bramki Faz 2, 3 i 4; publikacja przed testem jako 0.9,
  numer 1.0 po zaliczonym teście. Opublikowane jako 0.9 (strona b672de0, gra bez zmian względem 0.8).
  Worker z nową ceną Sonneta wdrożony 2026-10-26 (wersja b882fe32). Test 1.0 przeszedł 2026-10-26 (według autora,
  bez przesłanych liczb fps): bramki Faz 2, 3 i 4 zaliczone, strona opublikowana jako 1.0.
  2026-10-26 faza-4 scalona do main decyzją autora (mimo otwartej bramki Fazy 1); 6 nowszych commitów mrdooba z
  origin/main włączone do historii bez ich kodu (merge -s ours). Otwarte: pakiet dla urzędu (1.9c), pismo 4.6.
- Przez tydzień od 2026-10-26 autor codziennie patrzy na koszty w konsoli Anthropic (Usage). Koszt pytania: przewodnik
  ok. 0,03 centa, burmistrz ok. 0,7 centa; limity: 20 pytań / 10 min z adresu, 1000 dziennie, 30 USD miesięcznie
  (licznik w Workerze) + twardy limit 30 USD w konsoli Anthropic.
- Wszystkie sesje równoległe Fazy 4 zamknięte, ich gałęzie scalone do faza-4. Gałąź faza-4 wysłana na GitHub.

## Czat (Worker bielany-czat)
- Kod: worker/ (src/index.js limity i Turnstile, counters.js Durable Object, model.js Messages API i drugi bezpiecznik
  burmistrza, config.js modele i ceny), umowa z grą i komendy: docs/api-czat.md. Klient w grze: js/chat.js, js/phone.js.
- Bazy wiedzy: docs/wiedza-przewodnika.md → `node tools/wiedza-przewodnika.mjs`; docs/wiedza-burmistrza.md (publiczne
  strony urzędu i miasta) → `node tools/wiedza-burmistrza.mjs`; instrukcje w worker/prompts/. Po zmianie bazy: skrypt,
  testy, pytania kontrolne (`node tools/czat-pytania.mjs przewodnik|burmistrz`, wynik w docs/odpowiedzi-kontrolne-*.md).
- Lokalnie: `sh tools/czat-dev.sh` (Worker na 8787; klucz API autora w worker/.dev.vars, ignorowany przez git);
  bez klucza Worker odpowiada tekstem testowym. Strona testowa tools/czat-test.html.
- Cloudflare: Worker na trasie bielany.zbigniew.ai/api/*, sekrety ANTHROPIC_API_KEY i TURNSTILE_SECRET wpisał autor
  (nigdy ich nie oglądamy), widżet Turnstile „bielany-czat” (klucz strony w worker/wrangler.toml).
  Wdrożenie Workera: `npx --yes wrangler@3.114.15 deploy --config <repo>/worker/wrangler.toml` z katalogu scratchpad,
  tylko na wyraźne polecenie autora (bez niego tryb auto odrzuca wdrożenie).
- Wyłączniki bez wdrożenia: CHAT_OFF (cały czat), MAYOR_OFF (sam burmistrz):
  `echo 1 | npx --yes wrangler@3.114.15 secret put MAYOR_OFF --name bielany-czat`, włączenie: `secret delete`.
- Gra: CHAT_MAYOR w js/city-config.js pokazuje rozmowę z burmistrzem; ?czat=off wyłącza czat w przeglądarce.

## Gdzie jesteśmy
- Faza 0 zamknięta. Faza 1 zrobiona poza bramką (odłożone: test 1.8b na Windows, pakiet dla urzędu — docs/pakiet-urzad.md).
- Faza 1.5 zaliczona 2026-10-26. Faza 2 opublikowana, bramka (60 fps na Windows) czeka na test według docs/test-1.8b.md.
- Faza 3 (gałąź faza-3, plan docs/plan-fazy-3.md): kroki 3.1-3.8 zrobione i opublikowane 2026-10-25 (wersja b9bfcb1),
  razem z dodatkami: tabliczki MSI, zwierzęta w lasach, Stadion Hutnika, aplikacja Przewodnik. Bramka czeka na test na
  Windows; otwarte przed bramką: 52-56 fps pieszo przy Kamedułach (Chrome, M4), 30 fps zgłoszone w Edge (docs/backlog.md).
- Faza 4: patrz sekcja na górze.
- Historia: CHANGELOG.md (publiczne wersje 0.1-1.1 według publikacji na Cloudflare), docs/changelog-wewnetrzny.md
  (kroki i commity). Praca równoległa: docs/praca-rownolegla.md (koordynator + osobne sesje na gałęziach, modele:
  Haiku proste, Sonnet powtarzalne, Opus myślenie; scalanie do gałęzi fazy tylko na polecenie użytkownika).
- Drzewa GUGiK: strumień paczki 8,6 GB urwał się przy 355 z 484 arkuszy; data/bielany_trees_2023.json to stary wycinek
  (bbox z kroku 2.1) + nowy pas (kompletny).
- Panel przeglądarki w aplikacji bywa bez GPU: sprawdzać w Chrome (Claude in Chrome, użytkownik się zgodził) albo prosić
  użytkownika o Edge. Nie używać ctx.filter na dużych płótnach 2D (wysypuje proces GPU przeglądarki razem z WebGPU gry).
- Teren: js/terrain.js (groundY, drapeGeometry, groundPose), dane js/bielany-terrain.bin z tools/terrain-bielany.mjs
  (po zmianie dróg w geodanych uruchomić ponownie: wygładza teren pod głównymi drogami). Mosty: js/bridges.js
  (deckY, surfaceY, deckPose). Każdy nowy obiekt na ziemi bierze wysokość z groundY / surfaceY. ?plaski = płaska mapa.
- Testy: 239 zielonych, w tym test składni wszystkich modułów (po scaleniach sprawdzić też start gry w przeglądarce).
- Gałęzie: faza-0, faza-1, faza-1.5, faza-2, faza-3, faza-4 (bieżąca). main = wersja 1.0 (od 2026-10-26; oryginał mrdooba:
  tag nyc-original i jego historia w main). Kolejne fazy scalamy do main po bramkach.

## Publikacja
- https://bielany.zbigniew.ai (Cloudflare Pages, projekt szczesliwe-bielany, konto keymaker2005@gmail.com).
- Cloudflare Web Analytics (bez cookies) włączone 2026-10-28 w projekcie Pages (Metrics → Web Analytics); działa od
  następnego wdrożenia strony. Odczyt wejść z ostatnich ~3 dni bez panelu: GraphQL Cloudflare z tokenem wranglera
  (httpRequestsAdaptiveGroups, host bielany.zbigniew.ai, ścieżka /).
- Deploy: `node tools/build-dist.mjs`, potem z katalogu scratchpad (nie z repo!):
  `npx --yes wrangler@3.114.15 pages deploy <repo>/dist --project-name szczesliwe-bielany --branch main --commit-hash <hash> --commit-dirty=false`.
  wrangler 4.x psuje projekt (autoconfig Workers) — nie używać.
- build-dist dokleja ?v=<commit> do adresów modułów (inaczej przeglądarki mieszały stare pliki z nowymi).

## Narzędzia lokalne
- Node: ~/.local/node/bin (dopisać do PATH). gh: ~/.local/bin/gh (zalogowany jako keymaker2005).
- Serwer: `node tools/serve.mjs 8080`, podgląd w panelu przeglądarki (.claude/launch.json, nazwa „bielany”).
  Ukryty panel daje ~1 fps — pomiary fps tylko przy widocznym panelu.
- Testy: `node --test tests/*.test.mjs tests/*.test.cjs` (239 zielonych).
- Dane: `node tools/geo-bielany.mjs` generuje js/bielany-geodata.js; Overpass: tools/overpass.sh; budynki:
  data/extract_bielany_lod1.py (bez pyproj); drzewa: data/extract_bielany_trees.py (strumień 8,6 GB, ~40 min);
  teksty: tools/guide-texts.mjs.
- W konsoli strony: globalThis.bielany (missions, phone, courier, taxi, medic, trams, photo, teleport…).

## Ważne decyzje użytkownika
- Oficjalne nazwy zostają (Galeria Młociny itd.); oficjalny znak „M” metra; bez logo firm i insygniów służb.
- Burmistrz Grzegorz Pietruczuk: prawdziwa osoba, SMS-y w tonie z publicznych wypowiedzi, opublikowane (z dopiskiem
  „wiadomość w grze”). Decyzja z 2026-10-25: nadawca SMS-ów to „Burmistrz Bielan”, bez imienia i nazwiska, do czasu
  pisemnej zgody (js/guide.js, stała MAYOR).
- Wygląd ze zdjęć (Commons, Mapillary, ortofoto); Google Maps/Street View tylko do porównań.
- Piesi materialni + ragdoll (zgoda na zmianę pedestrians.js); do wersji dla urzędu: PEDESTRIAN_CONTACT = false
  w js/city-config.js.
- Moduły przenośne (controllers, cameras, audio-*, scene-culling) bez zmian; pedestrians.js zmieniony za zgodą.
- Użytkownik nie jest programistą: wszystko po polsku, krótko, komendy uruchamia Claude.

## Otwarte sprawy (docs/backlog.md)
- Błędy WebGPU przy starcie lokalnie (ciepła pamięć shaderów), raz zawieszenie po przeładowaniu publicznej strony.
- Landmarki: wysokości wież, rotunda AWF; Las Bielański i skarpa w Fazie 3.
- Tramwaje: brak kolizji z graczem i dzwonka; linia Marymoncką kończy się przy Cmentarzu Włoskim (dane OSM).
