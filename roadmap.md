# Roadmap
## Samlet serveropdeling og protester
- [x] Justerbare protestvinduer pr. afdeling og server, atomisk indsendelse og adgangskontrol
- [x] Servernavne/filtre i stewards-panelet og Discord-tags
- [x] Sikre resultater, imports og kendelser ved separate uploads
- [x] Serverkorrekte DNS/tiltrædelsespoint/team-point, reserver og deltagerlister
- [x] Kalender/beskeder, adskilte briefingrum og serverafgrænset lobby/practice-adgang
- [x] Regressionstests og kontrol af de nye felter/rettigheder i Lovable Cloud
- [ ] Browserkontrol af de ændrede sider — blokeret: lokal preview returnerer ingen HTML, også efter genstart
- [ ] Live-prøve af Discord-tags og lyd i begge briefingrum — kræver en kontrolleret testsession; ingen rigtige beskeder eller briefingændringer sendt i denne omgang

## Egne servernavne
- [x] Erstat hardcodede Pro/Am-mærker med ligaens gemte servernavne på liga-, afdelings-, forside- og resultatvisning
- [x] Kør tests og typekontrol
- [ ] Browserkontrol af liga-preview og servernavne — blokeret: lokal preview-server svarer ikke på HTML-sider efter genstart
## Ligaopsætning og admin-preview
- [x] Navngiv klasser uden at ændre deres tekniske klasse-/kategori-ID'er
- [x] Giv admins en Preview-knap og adgang til alle undersider for kladder; hold kladder lukkede for andre
- [x] Test klassenavne/adgang og typekontrollér flowet
## Membership-gated leagues
- [x] Persist league checkbox and enforce membership across enrollment paths
- [x] Authenticated one-time checkout, verified paid-webhook settlement/refunds, isolated entitlements
- [x] Same-league return refresh, private finance evidence and membership classification
- [x] Regression tests and preview verification of creation/editing and unchanged ungated signup; no live checkout, posting or publishing
- [ ] End-to-end payment/return verification — caller must authorize sandbox checkout activation and a test gated league; these remain disabled as requested
- [ ] Live activation — requires caller to publish, activate membership checkout and approve a membership → 4000 rule; existing tax approvals are preserved
## Pro-Am
- [x] Tilføj Pro-Am i ligaoprettelse og administrativ kørertildeling
- [x] Tilpas automatisk kategori og visningsrækkefølge
- [x] Tilføj særskilt Pro-Am til overlay-feed
- [x] Test og kontrollér ligaoprettelse: gemt/genåbnet kladde, mobilvalg, testdata fjernet
- [ ] Visning i selve overlayet — blokeret: separat LMU Danmark Live Hub-projekt er skrivebeskyttet her; dets lmu-types, lmu-normalize og kategori-/farvevisninger skal understøtte PRO-AM før PRO-prefix-match

## Bogføring
- [x] Database: kontoplan, journal, triggers, roller, Stripe-, bank-, bilags-, udlægs- og backuptabeller
- [x] Ren bogføringslogik + tests
- [x] Stripe-synk (import, webhook-indbakke, daglig kontrol) med dubletsikring
- [x] Bank-CSV-import, udgifter/bilag, matching
- [x] Udlæg med godkendelse og rater
- [x] Åbningskladder A og B (forhåndsvisning)
- [x] Rapporter, afstemning, perioder, eksport (CSV/PDF/ZIP)
- [x] Backup: fuld eksport, gendannelsestest, ekstern backup (afventer forbindelse)
- [x] Opsætningsguide + liste over ikke-afprøvet
- [ ] Automatic external backup — blocked: needs a Google Drive/Dropbox connection chosen by the user
- [ ] Live Stripe/bank/AI flows tested with real data — needs the treasurer's access and real files
- [ ] Stripe-saldo ved skæringspunkt: CSV-download via egen files.stripe.com-forbindelse (begrænset live-nøgle, kun Files-læseadgang)
- [x] Automatisk bogføring af donation/coaching-indbetalinger: klassifikator, bilag, prøvekørsel/genkørsel, daglig synk, tests
- [ ] Slå automatisk bogføring til — venter på: godkendte og aktive regler, momsbekræftelse og at automatisk bogføring slås til af kassereren

## Upload og teamoprydning
- [x] Servervalg efter ligaopsætning og Samlet felt til race/quali
- [x] Sikker teamsletning med Discord-oprydning og rollefjernelse ved udtrædelse
- [x] Regressionstests og typekontrol — 194 tests bestået, 2 eksisterende tests sprunget over
- [ ] Browserkontrol — blokeret: lokal forhåndsvisning leverer ingen HTML, heller ikke efter genstart
- [ ] Rigtig Discord-prøve — afventer et kontrolleret testteam; ingen eksisterende teams, medlemmer eller Discord-kanaler ændret ved kontrollen

## To Be Announced for tilmelding
- [x] Valg ved åbningsdato i ligaoprettelse og redigering
- [x] Visning på ligasiden med tilmelding og betaling lukket
- [x] Regressionstests og typekontrol — 30 medlemskabstests bestået, build OK
- [ ] Browserkontrol af formular og ligaside — lokal forhåndsvisning svarer ikke, heller ikke efter genstart

## Sponsorpuljer for præmier
- [x] Puljer og sponsorvalg i ligaoprettelse/redigering med eksisterende præmier bevaret
- [x] Sponsoroverskrifter på ligasiden og stabile P1/P2/P3
- [x] Regressionstests og typekontrol — 8 præmietests bestået, build OK
- [ ] Browserkontrol på mobil/desktop — blokeret: lokal forhåndsvisning leverer ingen HTML efter genstart; ingen rigtige ligaer ændret

## Frivilligt samtykke og kontosletning
- [x] Frivilligt mediesamtykke i profil, oprettelse og alle adgangskontroller
- [x] Sikker kontosletning med resultater/tider og bevaret betalingshistorik
- [x] Regressionstests og typekontrol
- [ ] Browserkontrol af profilgemning og rigtig kontosletning — lokal forhåndsvisning leverer ingen HTML, også efter genstart; ingen rigtige konti eller uploads ændret ved tests
