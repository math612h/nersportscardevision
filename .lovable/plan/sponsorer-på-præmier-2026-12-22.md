# Sponsorer på præmier

## Ændringer
1. Gør det muligt at oprette præmiepuljer i ligaoprettelse og redigering: vælg en sponsor fra sponsorlisten og tilføj de præmier, sponsoren har doneret, under denne pulje.
2. Vis sponsorens navn én gang som overskrift over puljen på ligasiden. List præmierne nedenunder som nu — uden gentagelse af sponsornavnet ved hver præmie.
3. Behold opdelingen i podiepræmier og lodtrækningspræmier. Podiepræmier beholder deres P1, P2, P3 osv., også når de fordeles mellem sponsorpuljer; placeringerne må ikke begynde forfra ved hver sponsor.
4. Bevar alle eksisterende præmietekster. Præmier uden sponsor kan fortsat vises og redigeres, og eksisterende præmier kan flyttes til en sponsorpulje.

## Tekniske detaljer
- Præmier gemmes i dag som tekstlister i ligaens `event_settings`. Udvid formatet med sponsorpuljer og eksplicitte podieplaceringer, og understøt fortsat de eksisterende tekstlister.
- Brug samme sponsoridentitet ved redigering og visning. En ændret rækkefølge eller slettet præmie må ikke flytte sponsorhenvisningen eller ændre en anden præmies podieplacering.
- Hvis en sponsor ikke længere kan vises, skal selve præmiepuljen fortsat være synlig.
- Der tilføjes ingen nye tabeller og ændres ikke på betalinger eller resultater.

## Kontrol
- Test bagudkompatibilitet, sponsorgruppering og at P1/P2/P3 følger den oprindelige placering.
- Kontroller oprettelse, redigering og offentlig præmievisning på mobil og desktop.
- Brug ikke ændringer i en rigtig liga som testdata.
