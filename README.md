# ECLIPSE PROTOCOL

**Gioca subito nel browser:** [https://eclipse-protocol-game.github.io/](https://eclipse-protocol-game.github.io/)  
**Scarica l'App Android (.APK) ottimizzata con cross-play P2P:** [eclipse-protocol.apk](https://eclipse-protocol-game.github.io/downloads/eclipse-protocol.apk)  
**Scopri il gioco (sito di presentazione):** [https://eclipse-protocol-game.github.io/presentazione/](https://eclipse-protocol-game.github.io/presentazione/)

Videogioco 2D di deduzione sociale sci-fi / cosmic horror in **Pixel Art HD 2.5D**, progettato da **Only_G4bb0**. Funziona in **singleplayer contro Bot tattici** e in **Multiplayer Online P2P** cross-play (PC Browser ↔ Mobile Browser ↔ App Android APK) tramite codici stanza a 5 caratteri o link d'invito diretto `?room=CODICE`.

## Novità v1.3.0

- **Mappe giganti (112×76 tile)**: Helios-IX, Villa Erebus, Abyss-04 e Security-87 rifatte con oltre il doppio della superficie, corridoi ad anello e porte che sigillano solo stanze intere (nessun giocatore resta intrappolato).
- **Profondità 2.5D**: muri a doppia altezza con cornici, ombre profonde, fasci di luce volumetrica, arredi estrusi in 3D e porte blindate a pannelli scorrevoli.
- **Prestazioni**: atlante di sprite unico per i personaggi, nebbia della visione morbida senza maschera stencil, pool di particelle a zero allocazioni.
- **Bot investigatori**: pathfinding A* a 8 direzioni con percorsi fluidi, testimoni reali di uccisioni/condotti/MedScan, autopsie del Medico in chat, trappole degli Ospiti dell’Eclissi e voti coerenti con le prove.
- **Nuova interfaccia**: Menu, Armeria, Lobby (con miniature delle mappe), Riunione e HUD ridisegnati con icone vettoriali e pulsanti radiali touch.
- **Chat vocale di prossimità** a maglia completa (tutti sentono tutti), attivabile da *Opzioni → Chat Vocale di Prossimità*.
- **Protocollo multiplayer v3**: web e APK vanno aggiornati entrambi per giocare insieme.

## Novità v1.2.0

- **App Android (.APK) nativa (Capacitor)** con orientamento orizzontale hardware (`sensorLandscape`), fullscreen immersivo, accelerazione WebGL e P2P cross-play completo con la versione web.
- **Ottimizzazione prestazioni mobile & desktop**: cache del raycast visivo, minimappa statica pre-disegnata, dirty-checking sui widget HUD e 3 preset di qualità (**Alta 128 raggi**, **Bilanciata 84**, **Prestazioni 56**) + contatore FPS opzionale.
- **4 Mappe 2.5D con Meccaniche Uniche**:
  - **Stazione Helios-IX** — Incrociatore in orbita d'eclissi con **Terminale CCTV multi-camera live** e **Scanner Biometrico** visibile.
  - **Villa Erebus** — Maniero-osservatorio occulto con **Sensori Laser di Movimento** e paratie stagne.
  - **Stazione Abyss-04** — Base abissale a 8.400m con **Console Bio-Sonar** acustico.
  - **Complesso Security-87** — Palco neon, sala arcade, ufficio guardia centrale con **doppie porte di sicurezza sigillabili** e 4 telecamere CCTV.
- **Armeria a 7 Livelli + Collab Cosplay Pack**: 18 tute, 7 pattern corazza, 8 visori/occhi, 16 caschi/maschere, 7 accessori collo, 7 oggetti in mano, 6 moduli schiena + Preset 1-Click (*Spring-Mech*, *Guardia Viola*, *Ghost-Mask*, *Fredbear-Unit*, *Freddy-Unit*, *Cyber-Oni*).
- **10 Ruoli Giocabili** (configurabili singolarmente nella tab **Ruoli** in Lobby), incluso il ruolo speciale Collab **L'Entità dietro il Massacro** con abilità `SPRING-OVERDRIVE` (18s di forma corazzata con Ascia Plasma e +32% velocità).
- **Motore Musicale Multitraccia & Chat Vocale di Prossimità**: melodie a 16 battute con batteria synth, eventi stagionali automatici o selezionabili (**Halloween** / **Inverno**) e voce WebRTC spaziale opt-in.

## Controlli

| Tasto | Azione |
|---|---|
| `WASD` / Frecce / Joystick Touch | Movimento |
| `E` / `Spazio` | Usa terminale / Completa task / Ripara sabotaggio |
| `R` | Segnala corpo / Convoca riunione d'emergenza |
| `Q` | Assimila bersaglio *(Ospiti dell'Eclissi)* |
| `F` / `C` | Entra/Esci dal condotto / Cambia uscita |
| `X` | Attiva abilità del ruolo speciale |
| `V` | Menu Sabotaggi & Sigilla Paratie *(Ospiti dell'Eclissi)* |
| `1` `2` `3` `4` | Emote sincronizzate (Saluto, Sospetto, Danza Zero-G, Scansione) |
| `M` | Mappa Tattica della stazione |
| `Esc` | Pausa / Chiudi finestra |

## Sito di presentazione

La pagina [`/presentazione/`](https://eclipse-protocol-game.github.io/presentazione/) racconta il gioco (mappe, ruoli, Armeria, multiplayer e il lavoro dietro la v1.3) ed è pubblicata insieme al gioco su GitHub Pages. È una seconda pagina Vite (`presentazione/index.html` + `src/landing/`), con immagini e sprite in `public/presentazione/`; il gioco resta la pagina principale `index.html`.

## Crediti

- **Creatore:** Only_G4bb0
