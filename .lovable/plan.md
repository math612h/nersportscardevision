# Sponsorer på præmier

## Ændringer
1. Tilføj et sponsorvalg ved hver præmie i ligaoprettelse og redigering. Vælg fra sponsorlisten eller lad feltet stå uden sponsor.
2. Behold podiepræmier som P1, P2, P3 osv. Vis sponsorens navn med teksten “Sponsoreret af …” under den tilhørende præmie.
3. Saml lodtrækningspræmier under den sponsor, der donerer dem, med sponsorens navn og logo samt præmierne listet nedenunder. Præmier uden sponsor vises i en separat gruppe.
4. Bevar alle eksisterende præmietekster. De vises uden sponsor, indtil en sponsor vælges.

## Tekniske detaljer
- Præmier gemmes i dag som tekstlister i ligaens `event_settings`. Udvid formatet med en sponsorhenvisning pr. præmie, og understøt fortsat de eksisterende tekstlister.
- Brug samme sponsoridentitet ved redigering og visning. En ændret rækkefølge eller slettet præmie må ikke flytte sponsorhenvisningen til en anden præmie.
- Genbrug sponsorernes eksisterende logoer. Hvis en sponsor ikke længere kan vises, skal selve præmien fortsat være synlig.
- Der tilføjes ingen nye tabeller og ændres ikke på betalinger eller resultater.

## Kontrol
- Test bagudkompatibilitet, sponsorgruppering og at P1/P2/P3 følger den oprindelige placering.
- Kontroller oprettelse, redigering og offentlig præmievisning på mobil og desktop.
- Brug ikke ændringer i en rigtig liga som testdata.
