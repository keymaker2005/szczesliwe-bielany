// js/gang/voices.js
// Who says what, aloud: at speed nobody reads. Every line is a recording (glosy/<key>.mp4, made from exactly this text:
// tests/voices.test.mjs compares it with glosy/lista.json) and a subtitle; without the recording, with the sound off or
// before it has loaded, the subtitle stands alone.
// One voice at a time in the ear (Rysiek on the phone, the police radio, the man himself), the more important cutting
// off the less; the voices of the street are separate and fade with distance.

const SPEAKERS = {
  rysiek: { name: 'Rysiek', line: 'phone' }, bohater: { name: '', line: 'self' }, radio: { name: 'Radio', line: 'radio' },
  odbiorca: { name: 'Odbiorca', line: 'street' }, wlasciciel: { name: 'Właściciel', line: 'street' }, paser: { name: 'Garaż', line: 'street' }, bandyta1: { name: '', line: 'street' }, bandyta2: { name: '', line: 'street' },
  obcy: { name: 'Obcy', line: 'street' }, bagaznik: { name: 'Bagażnik', line: 'boot' }, pasazer: { name: 'Pasażer', line: 'street' },
  kierowca: { name: '', line: 'street' }, kierowczyni: { name: '', line: 'street' }, przechodzien: { name: '', line: 'street' }, przechodnia: { name: '', line: 'street' },
};
// key: [speaker, text, weight (3 cuts in, 2 waits its turn, 1 only into silence), s before it may be said again]
const LINES = {
  r_karta1: ['rysiek', 'Masz auto, prawo jazdy i dług. Auto nie jest twoje.', 3],
  r_karta2: ['rysiek', 'Jest robota: paczka ze Starych Bielan na Młociny. Trzy minuty.', 3],
  r_karta3: ['rysiek', 'Nie pytasz, co w środku. Nie spóźniasz się. Nie przywozisz pał.', 3],
  r_auto: ['rysiek', 'Auto stoi pod blokiem, kluczyki w środku. Nie twoje, więc nie płacz po nim.', 3],
  r_start: ['rysiek', 'Trzy minuty. Potem dzwonię do twojej matki.', 3],
  r_polowa: ['rysiek', 'Połowa drogi. Nie zwalniaj.', 1], r_minuta: ['rysiek', 'Minuta. Ciśnij.', 2],
  r_pol_minuty: ['rysiek', 'Pół minuty. Szukam numeru do twojej matki.', 2], r_dziesiec: ['rysiek', 'Dziesięć sekund.', 2],
  r_po_czasie: ['rysiek', 'Po czasie. Stówa za każdą minutę.', 3],
  r_ogon: ['rysiek', 'Masz ogon. Nie przywoź mi go.', 3], r_bez_pal: ['rysiek', 'Mówiłem: bez pał. Zgub ich i wróć.', 3],
  r_czysto: ['rysiek', 'Czysto. Wracaj z paczką.', 3], r_blisko: ['rysiek', 'Nocznickiego, za pętlą. Nie trąb.', 2],
  r_urwalo: ['rysiek', 'Słyszę, że coś się urwało. Potrącę.', 1], r_zlom: ['rysiek', 'Ten złom zaraz stanie. Bierz inny.', 2, 30],
  r_strzelaj: ['rysiek', 'Strzelaj, nie gadaj.', 1], r_kasa: ['rysiek', 'Bierz kasę i znikaj.', 2],
  r_wygrana: ['rysiek', 'Dojechało. Dziś jesz.', 3], r_wygrana_zlom: ['rysiek', 'Dojechało. Auto na złom, ty jeszcze nie.', 3],
  r_wygrana_pozno: ['rysiek', 'Dojechało, ale po czasie. Policzyłem to sobie.', 3],
  r_koniec_czas: ['rysiek', 'Za późno. Oddałem robotę komuś, kto ma zegarek.', 3], r_koniec_pudlo: ['rysiek', 'Halo? Nie znam takiego nazwiska.', 3],
  c_karta1: ['rysiek', 'Żyjesz? To pracujesz.', 3], c_karta2: ['rysiek', 'Na Wrzecionie stoi bordowe auto. Klient już je kupił. Właściciel jeszcze nie sprzedał.', 3],
  c_karta3: ['rysiek', 'Odstawiasz do garażu na Barcickiej. Za każdą rysę płacisz ty.', 3], c_szukaj: ['rysiek', 'Bordowe, pod blokiem. Podejdź z buta i nie gap się w okna.', 3],
  c_nie_to: ['rysiek', 'Nie to. Bordowe, kurwa. Bordowe.', 3, 6], c_mam: ['bohater', 'Mam. Stówa, że zaraz ktoś krzyknie.', 3],
  c_obudzil: ['rysiek', 'Obudziłeś pół Wrzeciona. Jedź, zanim się zjadą.', 2], c_ogon: ['rysiek', 'Masz pały na ogonie. Nie bij się z nimi, to nie twój lakier.', 3],
  c_rysa1: ['rysiek', 'Słyszałem. Potrącam.', 2, 8], c_rysa2: ['rysiek', 'To ma być auto, nie puszka po piwie.', 2, 20], c_rysa3: ['rysiek', 'Jeszcze raz i klient tego nie weźmie.', 2, 30],
  c_polowa: ['rysiek', 'Połowa drogi. Patrz w lusterka.', 1], c_wracaj: ['rysiek', 'Gdzie leziesz? Auto zostało.', 2, 20],
  c_bez_pal: ['rysiek', 'Nie do garażu z ogonem. Zgub ich najpierw.', 3], c_czysto: ['rysiek', 'Czysto. Teraz do garażu.', 3], c_brama: ['rysiek', 'Środkowa brama. Powoli.', 3],
  c_wygrana: ['rysiek', 'Jak z salonu. Nie przyzwyczajaj się.', 3], c_wygrana_rysy: ['rysiek', 'Dojechało. Resztę zje lakiernik.', 3],
  c_koniec_zlom: ['rysiek', 'Tego nawet na części nie wezmą. Zostałeś z tym sam.', 3], c_koniec_czas: ['rysiek', 'Klient nie czekał. Auto kradzione, garaż zamknięty. Radź sobie.', 3],
  w_moje: ['wlasciciel', 'Ej! To moje auto! Stój!', 3], w_znam: ['wlasciciel', 'Znam twoją mordę, gnoju!', 3], w_dzwonie: ['wlasciciel', 'Dzwonię na policję!', 3],
  s_stop: ['paser', 'Dawaj, dawaj. Stop. Gaś światła.', 3],
  n_karta1: ['rysiek', 'Nie śpisz? To dobrze. Auto też nie śpi.', 3], n_karta2: ['rysiek', 'Zabierasz je z Chomiczówki i stawiasz pod Lasem Młocińskim.', 3],
  n_karta3: ['rysiek', 'Bagażnika nie otwierasz. Jak puka, dajesz głośniej radio.', 3], n_szukaj: ['rysiek', 'Szare, pod blokiem. Poznasz po tym, że puka.', 3],
  n_nie_to: ['rysiek', 'To nie puka. Szukaj tego, co puka.', 3, 6], n_slysze: ['bohater', 'Ktoś tam jest. Nie pytam.', 3],
  n_powoli: ['rysiek', 'Każdy krawężnik słychać aż u mnie. Powoli.', 2], n_radio: ['rysiek', 'Słychać go na ulicy. Daj radio!', 3],
  n_patrol: ['rysiek', 'Przed tobą stoją pały. Jedź jak do kościoła.', 3], n_patrol2: ['rysiek', 'Drugi patrol. Noga z gazu.', 3],
  n_minal: ['bohater', 'Nawet nie spojrzeli.', 2], n_minal2: ['rysiek', 'Dobrze. Teraz już tylko domy i drzewa.', 2],
  n_uslyszeli: ['rysiek', 'Ktoś usłyszał i zadzwonił. Zaraz tu będą.', 3], n_ogon: ['rysiek', 'Masz ogon i pasażera. Zgub jedno, dowieź drugie.', 3],
  n_wracaj: ['rysiek', 'Wracaj do auta. On sam nie pojedzie.', 2, 20], n_polowa: ['rysiek', 'Połowa. On też to liczy.', 1],
  n_las: ['rysiek', 'Ulica się kończy, zaczyna się las. Tam stajesz.', 3], n_bez_pal: ['rysiek', 'Z pałami do lasu? Zgub ich najpierw.', 3], n_czysto: ['rysiek', 'Cisza. Teraz do lasu.', 3],
  n_otworz: ['rysiek', 'Zgaś silnik. Teraz możesz otworzyć.', 3],
  n_wygrana: ['rysiek', 'To był klient. Za taksówkę liczę drożej.', 3], n_wygrana_siniaki: ['rysiek', 'To był klient. Policzył siniaki i chce rabat.', 3],
  n_koniec_auto: ['rysiek', 'Auto stoi, on puka, ludzie patrzą. Zostaw i znikaj.', 3], n_koniec_czas: ['rysiek', 'Nie doczekali się. Teraz szukają jego i ciebie.', 3],
  t_ile: ['bagaznik', 'Daleko jeszcze?!', 1, 24], t_umowa: ['bagaznik', 'Nie tak się umawialiśmy!', 1, 40], t_place: ['bagaznik', 'Ktoś mi za to zapłaci!', 1, 40],
  t_duszno: ['bagaznik', 'Tu nie ma czym oddychać!', 1, 40], t_zona: ['bagaznik', 'Moja żona cię znajdzie!', 1, 50], t_radio: ['bagaznik', 'Ścisz to! Błagam!', 1, 14],
  t_dziura: ['bagaznik', 'Kurwa, moja głowa!', 1, 9], t_glowa: ['bagaznik', 'Patrz na drogę!', 1, 12], t_delikatnie: ['bagaznik', 'Ja tu leżę, człowieku!', 1, 15],
  t_nareszcie: ['pasazer', 'No nareszcie. Następnym razem biorę autobus.', 3],
  p_puka: ['radio', 'Słyszysz? W tym aucie coś puka. Za nim!', 3], p_za_szybko: ['radio', 'A ten gdzie się tak spieszy? Za nim!', 3],
  d_karta1: ['rysiek', 'Dziś nic nie wozisz. Dziś wracasz do domu.', 3], d_karta2: ['rysiek', 'Od rana ktoś o ciebie pyta. Nie w mundurze.', 3],
  d_karta3: ['rysiek', 'Dojedziesz sam, skreślam dziewięć stów. Przywieziesz ich pod dom, to już nie masz domu.', 3],
  d_auto: ['rysiek', 'Auto stoi na Słodowcu. Wsiadaj i patrz w lusterka.', 3], d_start: ['rysiek', 'Na Piaski. Spokojnie, jakbyś wracał z pracy.', 3],
  d_ogon: ['rysiek', 'Czarne auto za tobą. Wczoraj stało pod moim blokiem.', 3], d_skrec: ['rysiek', 'Skręcaj w osiedle. Zgubisz ich między blokami.', 2],
  d_atak: ['rysiek', 'Już się nie chowają. Gaz!', 3, 12], d_zgubiony: ['rysiek', 'Nie widać ich. Teraz do domu.', 3], d_cisza: ['bohater', 'Zostali na światłach.', 3],
  d_drugi: ['rysiek', 'Jest drugi. Ten czekał na Piaskach.', 3], d_czysto: ['rysiek', 'Czysto. Do domu, zanim zawrócą.', 3],
  d_nie_tu: ['rysiek', 'Nie z nimi! Miń dom i jedź dalej!', 3], d_schowaj: ['rysiek', 'Stój i zgaś światła. Jeszcze krążą.', 3],
  d_nowe: ['bohater', 'Nowe auto. Tego nie znają.', 3, 10], d_rozbity: ['bohater', 'Ten już za mną nie pojedzie.', 3, 6],
  d_strzal: ['rysiek', 'Strzelasz pod oknami? Zaraz będą i pały.', 2], d_paly: ['rysiek', 'Z pałami pod klatkę? Sąsiadka ma oczy. Zgub ich.', 3],
  d_polowa: ['rysiek', 'Połowa. Nie patrz na nich, patrz na drogę.', 1], d_klucze: ['bohater', 'Klucze. Drzwi. Oba zamki.', 3],
  d_wygrana: ['rysiek', 'Jesteś w domu. Nie zapalaj światła.', 3], d_wygrana_glosno: ['rysiek', 'Jesteś w domu. Słyszało cię pół Piasków.', 3],
  d_koniec_dom: ['rysiek', 'Znają adres. Pakuj się, masz pięć minut.', 3], d_koniec_zlapany: ['rysiek', 'Nie odbierasz. Znaczy, siedzisz już u nich.', 3],
  d_koniec_czas: ['rysiek', 'Za długo krążysz. Do domu już nie jedź, oni tam są.', 3], d_obcy: ['obcy', 'Wysiadaj. Pogadamy u nas.', 3],
  r_koniec_trup: ['rysiek', 'Halo? Halo? No trudno.', 3],
  b_czterech: ['bohater', 'Czterech. Na jedną paczkę.', 3], b_blacha: ['bohater', 'Blacha poszła. Dalej z buta.', 3], b_jeden_mniej: ['bohater', 'Jeden mniej.', 1, 6],
  b_lezal: ['bohater', 'Ktoś leżał. Nie patrzę.', 1, 8], b_zielone: ['bohater', 'Miał zielone. Było.', 1, 8], b_wycieraczki: ['bohater', 'Wycieraczki to rozmażą.', 1, 8],
  b_wysiadka: ['bohater', 'Wysiadka!', 2, 2], b_autobus: ['bohater', 'Autobusem pan wróci.', 1, 20], b_ubezpieczone: ['bohater', 'Ubezpieczone? To o co chodzi.', 1, 20],
  b_przeladowanie: ['bohater', 'Przeładowuję!', 1, 7], b_dostalem: ['bohater', 'Kurwa, dostałem!', 2, 9], b_cisza: ['bohater', 'Cisza. Kasa leży.', 2],
  p_widze1: ['radio', 'Widzę go. Jedzie na Młociny.', 2, 25], p_widze2: ['radio', 'Mam go przed sobą.', 2, 12],
  p_zgubil1: ['radio', 'Zgubiłem go. Sprawdzam podwórka.', 2, 14], p_zgubil2: ['radio', 'Nie ma go. Krążymy.', 2, 14],
  p_odpuszcza: ['radio', 'Odpuszczamy. Wracamy na patrol.', 3], p_wsparcie: ['radio', 'Potrzebuję drugiego wozu!', 2, 30], p_rozbity: ['radio', 'Rozbiłem się. Nie jadę dalej.', 2, 8],
  p_stoj1: ['radio', 'Zatrzymaj pojazd!', 1, 45], p_stoj2: ['radio', 'Na pobocze! Natychmiast!', 1, 45],
  p_poscig1: ['radio', 'Skręca! Trzymajcie go!', 1, 45], p_poscig2: ['radio', 'Jedzie jak wariat. Po chodnikach.', 1, 60], p_poscig3: ['radio', 'Zajeżdżam mu drogę.', 1, 45], p_poscig4: ['radio', 'Nie strzelać, kurwa, ludzie na ulicy!', 1, 60], p_areszt: ['radio', 'Ręce na kierownicę! Nie ruszaj się!', 3],
  o_kasy_nie_ma: ['odbiorca', 'Paczka jest, kasy nie ma. Możesz iść. Albo i nie.', 3],
  g_bierz: ['bandyta1', 'Bierz go!', 2], g_dostalem: ['bandyta1', 'Dostałem!', 2, 4], g_z_boku: ['bandyta2', 'Z boku go, z boku!', 1, 6], g_gdzie: ['bandyta2', 'Gdzie on jest?!', 1, 9],
  k_auto1: ['kierowca', 'Co pan robi?! To moje auto!', 2], k_auto2: ['kierowczyni', 'Zostaw to! Ludzie, policja!', 2],
  f_debil: ['przechodzien', 'Patrz, jak jedziesz, debilu!', 1, 7], f_wariat: ['przechodnia', 'Wariat! Zabije kogoś!', 1, 7], f_uciekaj: ['przechodzien', 'Uciekaj! On strzela!', 1, 12],
};

const URL_OF = (key) => new URL(`../../glosy/${key}.mp4`, import.meta.url);

class Voices {
  // audio: the city's mixer (js/audio-system.js); hud: say(who, text, s)
  constructor(audio, hud) {
    Object.assign(this, { audio, hud });
    this.buffers = new Map(); // key -> AudioBuffer | null (none)
    this.bytes = new Map(); // key -> what has come from the server and is not decoded yet
    this.last = new Map(); // key -> when it was last said
    this.now = 0;
    this.ear = null; // { key, weight, until, node }
    this.waiting = null;
    this.street = null;
  }

  get ctx() { return this.audio.enabled && this.audio.context?.state === 'running' ? this.audio.context : null; }

  // Fetch everything in the background, the first scenes first; about a megabyte. The bytes wait for the mixer: with the
  // sound off at the start (or before the first tap) there is nothing to decode them with yet, so decode() is asked again
  // sooner: the lines of the job that is loaded
  fetchAll(sooner = []) {
    if (this.first) return;
    const get = async (key) => {
      try { const r = await fetch(URL_OF(key)); if (r.ok) this.bytes.set(key, await r.arrayBuffer()); } catch { /* the subtitle stands alone */ }
      await this.decode(key);
    };
    const keys = [...new Set([...sooner, ...Object.keys(LINES)])], lane = async () => { for (let key; (key = keys.shift());) await get(key); };
    this.first = Promise.all(keys.splice(0, 5).map(get)); // the cards and the first call
    this.first.then(() => Promise.all([lane(), lane(), lane()]));
  }

  async decode(key) {
    const c = this.audio.context, data = this.bytes.get(key);
    if (!c || !data) return;
    this.bytes.delete(key);
    try { this.buffers.set(key, await new Promise((ok, no) => c.decodeAudioData(data, ok, no))); } catch { this.buffers.set(key, null); }
  }

  // Resolves when these can be heard, or after `patience` ms: then they are only read
  async ready(keys, patience) {
    const until = performance.now() + patience;
    while (this.ctx && performance.now() < until && !keys.every((k) => this.buffers.has(k))) await new Promise((r) => setTimeout(r, 60));
  }

  // The first scenes are heard, not read: resolves when their recordings can be played
  async load() {
    this.fetchAll();
    this.decoded = this.audio.context;
    const waiting = [...this.bytes.keys()].map((k) => this.decode(k));
    await this.first;
    await Promise.all(waiting);
  }

  // The way a voice reaches the ear: a phone and a radio are narrow, the radio crackles; the street is as far as it is
  chain(c, line, gain) {
    const g = c.createGain();
    g.gain.value = gain;
    const out = this.audio.compressor;
    if (line === 'phone' || line === 'radio') {
      const hp = c.createBiquadFilter(), lp = c.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = line === 'radio' ? 520 : 260;
      lp.type = 'lowpass'; lp.frequency.value = line === 'radio' ? 2500 : 3900;
      if (line === 'radio') {
        const crush = c.createWaveShaper(), curve = new Float32Array(257);
        for (let i = 0; i < 257; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 3.2) * 0.62; }
        crush.curve = curve;
        hp.connect(lp).connect(crush).connect(g).connect(out);
      } else hp.connect(lp).connect(g).connect(out);
      return hp;
    }
    if (line === 'boot') { // through the back seat
      const lp = c.createBiquadFilter(), body = c.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.9;
      body.type = 'peaking'; body.frequency.value = 260; body.gain.value = 7; body.Q.value = 1.2;
      body.connect(lp).connect(g).connect(out);
      return body;
    }
    g.connect(out);
    return g;
  }

  play(key, line, gain) {
    const c = this.ctx, b = this.buffers.get(key);
    if (!c || !b) return null;
    const s = c.createBufferSource();
    s.buffer = b;
    s.connect(this.chain(c, line, gain));
    s.start();
    return { stop() { try { s.stop(); } catch { /* already over */ } }, length: b.duration };
  }

  /**
   * Say a line. distance: m to whoever says it (voices of the street). now: this moment or never, it does not wait. Returns whether it was said or will be.
   * Something heavier is being said: it waits (weight 2 and up, for 2.5 s or until that is over) or is dropped.
   */
  say(key, { distance = 0, silent = false, now = false } = {}) {
    const L = LINES[key];
    if (!L) return false;
    const [who, text, weight, again = 0] = L, sp = SPEAKERS[who];
    if (this.now - (this.last.get(key) ?? -1e9) < again) return false;
    if (sp.line === 'boot') { // he shouts into the gaps: nobody waits for him
      if ((this.ear && this.ear.until > this.now) || (this.street && this.street.until > this.now)) return false;
      const node = this.play(key, 'boot', 1.7), length = node?.length ?? text.length * 0.06;
      this.street = { weight, node, until: this.now + length };
      this.last.set(key, this.now);
      this.hud.now(sp.name, text, length + 0.3);
      return true;
    }
    if (sp.line === 'street') {
      if (distance > 45 || (this.street && this.street.until > this.now && this.street.weight >= weight)) return false;
      this.street?.node?.stop();
      const node = this.play(key, 'street', 1.25 / (1 + distance * 0.09));
      this.street = { weight, node, until: this.now + (node?.length ?? 1.2) };
      this.last.set(key, this.now);
      if (weight >= 3 && !silent) this.hud.now(sp.name, text, Math.max(1.4, (node?.length ?? text.length * 0.06) + 0.3));
      return true;
    }
    if (this.ear && this.ear.until > this.now && this.ear.weight >= weight && !(weight === 3 && this.now - this.ear.since > 0.7)) {
      if (weight < 2 || now || (this.waiting && this.waiting.weight > weight && this.waiting.until > this.now)) return false;
      this.waiting = { key, silent, weight, until: Math.max(this.now + 2.5, this.ear.until + 0.4) };
      return true;
    }
    this.ear?.node?.stop();
    const node = this.play(key, sp.line, sp.line === 'self' ? 1.0 : 1.15);
    const length = node?.length ?? Math.max(1.1, text.length * 0.06);
    this.ear = { key, weight, node, since: this.now, until: this.now + length + 0.12 };
    this.last.set(key, this.now);
    if (this.waiting?.key === key) this.waiting = null;
    if (!silent) this.hud.now(sp.name, text, length + 0.35);
    return true;
  }

  any(keys, o) { const k = keys[Math.floor(Math.random() * keys.length)]; return this.say(k, o) || keys.some((q) => q !== k && this.say(q, o)); }
  length(key) { return this.buffers.get(key)?.duration ?? LINES[key][1].length * 0.065; }

  hush() { this.ear?.node?.stop(); this.street?.node?.stop(); this.ear = this.street = this.waiting = null; }
  reset() { this.hush(); this.last.clear(); }

  update(dt) {
    this.now += dt;
    if (this.bytes.size && this.audio.context && this.decoded !== this.audio.context) this.load(); // the sound came on later
    const w = this.waiting;
    if (w && (!this.ear || this.ear.until <= this.now)) { this.waiting = null; if (w.until > this.now) this.say(w.key, w); }
    // the city steps back while somebody talks
    const c = this.ctx;
    if (!c || !this.audio.mix) return;
    const talking = (this.ear?.node && this.ear.until > this.now) || (this.street?.node && this.street.weight >= 3 && this.street.until > this.now);
    if (talking !== this.ducked) { this.ducked = talking; this.audio.mix.gain.setTargetAtTime(talking ? 0.5 : 1, c.currentTime, talking ? 0.06 : 0.35); }
  }
}

export { LINES, SPEAKERS, Voices };
