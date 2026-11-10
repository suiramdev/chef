# UI de Chef

Primitives React détenues par Chef, générées avec **shadcn 4.21.0**, **Base UI** et le preset **`b37ZhrPZw`** (`base-nova`, neutral/indigo, Outfit ; les icônes Lucide du preset sont remplacées par Central Icons, voir plus bas). Le CSS Tailwind v4 est partagé avec les consommateurs. Storybook est le seam de démonstration et de test ; aucun daemon ou Electron n'est nécessaire.

## Lancer et vérifier

Prérequis : **Node ≥ 22.12**, **Bun ≥ 1.4.4**. Bun gère les dépendances et lance les scripts ; les CLI Storybook/Vitest utilisent Node. Versions résolues dans le lockfile racine.

Depuis la racine du dépôt :

```sh
bun install --frozen-lockfile
bun run --cwd packages/ui playwright install chromium
bun run storybook
```

Storybook s'ouvre sur `http://localhost:6006`. Le bouton de thème bascule clair/sombre. Les contrôles permettent de choisir variante, taille et état désactivé. La story **Toggle / Text Style** utilise un état React réel : cliquer sur Bold modifie le texte d'aperçu et son statut ; Espace désactive de nouveau le formatage. Les icônes et la police sont locales.

```sh
# Vérification ciblée pendant le développement
bun run --cwd packages/ui typecheck
bun run --cwd packages/ui test:storybook src/stories/toggle.stories.tsx

# Toutes les stories, sans mode watch, depuis le monorepo
bun run test:storybook

# Construire puis ouvrir le catalogue statique
bun run build:storybook
bun run --cwd packages/ui preview:storybook
```

Les mêmes scripts existent directement dans le workspace UI. Arrêter le serveur de développement avant d'utiliser le preview statique sur le même port. Le script `test:storybook:watch` est disponible pour itérer. Les fonctions `play` s'exécutent aussi dans l'interface Storybook ; les exécutions non interactives utilisent Vitest avec le fournisseur Playwright et un vrai Chromium. Le runner est limité à ce workspace.

Un test doit observer une intention et son résultat (valeur, état pressé, désactivation, focus), jamais les wrappers ou classes CSS internes. Avant livraison, ouvrir aussi le catalogue construit et inspecter les thèmes, Outfit, les icônes et le focus clavier : un test vert n'est pas une preuve visuelle.

## Consommer le package

Déclarer `@chef/ui` comme dépendance workspace et utiliser ses exports, sans alias vers les sources :

```tsx
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Input } from "@chef/ui/components/input";
import { Toggle } from "@chef/ui/components/toggle";
import { Sidebar, SidebarProvider, SidebarTrigger } from "@chef/ui/components/sidebar";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@chef/ui/components/sheet";
import { Toaster } from "@chef/ui/components/sonner";
import "@chef/ui/styles.css";
```

Le consommateur React/Vite active Tailwind v4. La feuille partagée déclare ses sources de composants pour que leurs classes soient générées même depuis un autre workspace. Une classe `dark` sur un ancêtre active le thème sombre. React est une peer dependency ; Storybook et le runner sont des outils de développement et ne font pas partie des exports.

Les icônes viennent de [Central Icons](https://iconists.co/central), variante trait `@central-icons-react/round-outlined-radius-3-stroke-2` (licence payante d'iconists), déclarée dans `packages/ui` et `apps/desktop`. La variante pleine `@central-icons-react/round-filled-radius-3-stroke-2`, déclarée dans `packages/ui`, sert aux icônes d'état, comme le bouton de la sidebar. Importer chaque icône par son chemin (`@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsGear2`), jamais le barrel `CentralIcon`. Les icônes sont décoratives par défaut (`aria-hidden`) et se dimensionnent en CSS comme les autres SVG (`size-4`, `[&_svg]:size-*`). Préférer `IconCrossMedium` et `IconPlusMedium` pour les croix et plus ; les chevrons `Small` sont trop petits sous 16 px, utiliser `IconChevronRight`/`IconChevronLeft`. Le CLI shadcn génère encore des imports `lucide-react` (le preset déclare `iconLibrary: "lucide"`) : remplacer chaque icône par son équivalent Central avant de livrer un composant ajouté, sans réintroduire `lucide-react`. Le script `preinstall` du paquet vérifie `CENTRAL_LICENSE_KEY`, mais Bun bloque les scripts des dépendances non approuvées : la licence reste à fournir par l'équipe.

`SidebarProvider` entoure `Sidebar` et le contenu associé ; `SidebarTrigger` ouvre la navigation, y compris en petit écran. Adaptation locale : la variante `sidebar` n’a pas de bordure latérale (`border-r`/`border-l` retirées du conteneur), la sidebar partageant le fond de l’application ; la conserver lors d’une régénération. Le package exporte aussi `TooltipProvider` depuis `@chef/ui/components/tooltip` pour les libellés des boutons repliés. Placer `Toaster` une seule fois à la racine du renderer, sous `ThemeProvider` de `next-themes` ; les actions appellent `toast` depuis `sonner`. Le desktop conserve le thème clair/sombre dans le stockage local d'Electron et signale avec Sonner la perte puis le retour de connexion au service local.

`Sheet` compose le vrai dialogue Base UI (focus modal, Escape et retour au déclencheur). `SheetContent` accepte `side`, `closeLabel` pour traduire l’action de fermeture et `instant` pour supprimer la transition de cette ouverture/fermeture, sans modifier le comportement des autres consommateurs. La durée, le mouvement réduit et la politique clavier/pointeur appartiennent à l’appelant. La story **Sheet / Editing** vérifie son cycle de focus et un formulaire contrôlé ; les choix de dépôt restent dans le renderer.

`Collapsible` compose le Collapsible de Base UI sans style : le déclencheur porte `aria-expanded` et `data-panel-open`, le panneau expose `--collapsible-panel-height` avec `data-starting-style`/`data-ending-style` pour animer sa hauteur. Comme pour `Sheet`, durée, mouvement réduit et politique clavier/pointeur appartiennent à l’appelant. La story **Collapsible / Folder** vérifie l’ouverture au pointeur, la fermeture au clavier et le focus conservé sur le déclencheur.

### Composer et Model Picker

Primitives Chef (hors registre shadcn), calquées sur le composeur de [t3code](https://github.com/pingdotgg/t3code). Elles sont finies telles quelles : le consommateur ne passe que des classes de disposition.

`@chef/ui/components/composer` fournit la carte arrondie `Composer` (anneau de focus quand la saisie a le focus ; `render={<form onSubmit={…} />}` pour en faire un formulaire), `ComposerFooter` avec `ComposerFooterStart`/`ComposerFooterEnd`, `ComposerControlSeparator` et `ComposerControl`. `ComposerControl` est un bouton fantôme compact (`icon` décoratif, libellé en `children`, `chevron` optionnel, `type="button"` par défaut même via `render` pour ne jamais soumettre le formulaire du composeur) ; `aria-pressed` marque un interrupteur actif. Il accepte `render` de Base UI : `<ComposerControl render={<PopoverTrigger />} chevron>…</ComposerControl>` fusionne ses props et sa classe dans le déclencheur (Popover, Menu, Select). `ComposerSubmit` est le bouton rond d'envoi : `mode="send"` est un `type="submit"`, `mode="stop"` un `type="button"` qui appelle `onStop` ; `label` (obligatoire) devient son nom accessible, `busy` affiche un spinner et pose `aria-busy`.

`@chef/ui/components/composer-editor` exporte `ComposerEditor`, la saisie du composeur : un éditeur [Lexical](https://lexical.dev) en texte brut (`lexical`, `@lexical/react`, `@lexical/utils`), sans mise en forme, qui grandit jusqu'à un plafond puis défile. Entrée appelle `onSubmit`, Maj+Entrée insère un saut de ligne, une touche de validation d'IME (`isComposing`, `keyCode` 229) ne soumet jamais ; annuler/rétablir viennent de l'historique Lexical, un collage n'insère que `text/plain` et un collage de fichiers part dans `onPasteFiles`. Les mentions sont des nœuds décorateurs atomiques : le curseur les franchit d'un seul pas, Retour arrière en supprime une entière, leur contenu n'est pas éditable et une copie donne leur texte. `value` n'est que la valeur initiale (sans prendre le focus) ; `onChange` reçoit `{ text, mentions }` où chaque mention porte `start`/`end` en unités UTF-16 du `text` sérialisé (fin exclusive, paragraphes joints par `\n`) et son `ComposerMentionData` (`key`, `kind`, `text` sérialisé — `@<libellé>` ou `/<nom>` par convention de l'appelant —, `label`, `title`, `description`, `payload` opaque rendu tel quel). Le handle (`ref`) offre `focus`, `clear`, `setValue` et `insertMention`, qui remplace le déclencheur actif par la puce suivie d'une espace ; tous déclenchent `onChange`. `onTriggerChange` signale `@` (en début de ligne ou après une espace ou une ponctuation) et `/` (en début de ligne ou après une espace) avec la requête qui suit et `getAnchorRect()` (rectangle du caractère déclencheur), ou `null` hors déclencheur et quand l'éditeur perd le focus. Tant qu'un déclencheur est actif, `onMenuKey` reçoit ArrowUp/ArrowDown/Enter/Tab/Escape sans modificateur et retourne `true` s'il les consomme ; sinon la touche garde son comportement normal, et l'appelant gère lui-même la fermeture par Échap. La saisie a le rôle `combobox` (`aria-autocomplete="list"`, `aria-expanded`, `aria-controls`, `aria-activedescendant` transmis) ; `disabled` pose `aria-disabled="true"` et `contenteditable="false"`. Le texte indicatif `placeholder` est rendu à côté de la zone éditable, masqué aux lecteurs d'écran.

Le même module fournit les mentions et le contexte du message. `ComposerMention` est la puce en ligne d'une mention : pastille arrondie sur la ligne de base du texte, icône du type (dossier, fichier, compétence), libellé tronqué, suffixe atténué « skill » pour une compétence, info-bulle `title`/`description` (la `description` est aussi lue par les lecteurs d'écran). Hors éditeur (transcription), elle est focalisable quand elle a une info-bulle ; `focusable={false}` l'en retire, comme dans l'éditeur où elle entre en fondu + `scale(0.96→1)` en 150 ms (fondu seul en mouvement réduit). `ComposerMenuPopover` (`open`, `getAnchorRect`) place le menu dans un portail, au-dessus du déclencheur et aligné sur lui, retourné en dessous faute de place (Floating UI), sans animation ni gestion du focus : le focus et la tabulation restent dans la saisie. `ComposerContext` est la rangée de pièces jointes (`role="list"`, nom par défaut « Context », masquée quand elle est vide ; ses puces deviennent des `listitem`). `ComposerChip` affiche `icon` ou une vignette `thumbnail` (20 px), un libellé tronqué en `children`, un `status` `pending` (spinner, `aria-busy`, opacité réduite) ou `error` (anneau destructif), et une info-bulle `title`/`description` dont la `description` est aussi lue par les lecteurs d'écran. Avec `onRemove`, `removeLabel` est obligatoire et nomme le bouton × (cible de 24 px) ; sans `onRemove`, la puce est en lecture seule et devient focalisable si elle a une info-bulle. Elle entre en fondu + `scale(0.96→1)` en 150 ms via `@starting-style` (fondu seul en mouvement réduit). `ComposerMenu` est la `listbox` défilante posée dans `ComposerMenuPopover`, avec `ComposerMenuGroup` (`label`, `role="group"`) et `ComposerMenuItem` (`id` pour `aria-activedescendant`, `active` → `aria-selected`, `icon`, `label`, `description`, `truncate="start"` pour garder la fin d'un chemin). Une option ne prend jamais le focus (pointeur bloqué au `pointerdown`) et l'option active défile dans la vue ; le filtrage et la sélection appartiennent à l'appelant. `ComposerDropOverlay` (`visible`, texte par défaut « Drop files to attach ») recouvre la carte en fondu de 150 ms sans capter le pointeur ; le glisser-déposer reste géré par l'appelant. Sans `children`, `ComposerControl` devient un bouton icône carré (nommé par `aria-label`), par exemple pour joindre des fichiers ; tous les contrôles se compriment à `scale(0.97)` à l'appui.

`@chef/ui/components/model-picker` exporte `ModelPicker` et ses types (`ModelPickerProvider`, `ModelPickerModel`, `ModelPickerValue`, `ModelPickerProps`). Le déclencheur est un `ComposerControl` nommé `Model: <fournisseur>, <modèle>` (ou `placeholder` sans valeur ; `triggerProps` permet de le remplacer). Le popover (`dialog` « Choose model ») contient une barre verticale `toolbar` « Providers » (Favorites puis un bouton par fournisseur, `aria-pressed`, info-bulle, flèches haut/bas, flèche droite vers la recherche), un champ `combobox` « Search models » focalisé à l'ouverture, et une `listbox` d'`option` pilotée par `aria-activedescendant`. Chaque fournisseur a une ligne `Default` (`modelId: null`), sauf avec `defaultOption: false`. La recherche couvre tous les fournisseurs et classe nom, description, identifiant et nom du fournisseur jeton par jeton (exact, préfixe, début de mot, inclusion, puis sous-séquence à partir de trois caractères), favoris en tête. Flèches haut/bas (avec bouclage) déplacent la ligne active, Entrée sélectionne et ferme, une frappe hors du champ y retourne, Échap ferme et rend le focus au déclencheur. Chaque modèle a un bouton étoile `Favorite <modèle>` / `Unfavorite <modèle>` (`aria-pressed`) qui appelle `onFavoriteChange` ; les favoris sont la source de l'entrée Favorites. Avec `lockedProviderIds`, les fournisseurs absents de la liste et leurs modèles sont `aria-disabled` avec la raison « Locked to this mission » ; un fournisseur `disabled` affiche `status`, un modèle son `disabledReason`. Sinon, un `status` non bloquant complète le nom du bouton de fournisseur (`<nom> (<status>)`) et décrit sa ligne Default. `loadingProviderIds` affiche un état « Loading models… » annoncé ; `footer` ajoute une rangée d'actions. Les transitions respectent `prefers-reduced-motion`.

Les stories **Composer** (Overview, Send And Stop, Toggle Control, Disabled, Inline Mentions, Mention Menu, Mention Keyboard, Pick Skill, Atomic Chips, Multiline Offsets, Paste Plain Text, Ime Composition, Attachment Tray, Drop Overlay, Drop Files) et **Model Picker** (Overview, Keyboard Selection, Search Across Providers, Favorites And Default, Locked Provider) vérifient croissance de la saisie, envoi par bouton et par Entrée, saut de ligne par Maj+Entrée, désactivation, menu de mentions ancré au déclencheur, mentions et compétences au clavier et au pointeur, puces atomiques (flèches et Retour arrière), positions sérialisées autour des puces et à travers les lignes, collage en texte brut et de fichiers, validation d'IME sans envoi, retrait d'une pièce jointe, dépôt de fichiers (envoi puis refus au-delà de 20 Mo), sélection clavier avec retour du focus, filtrage, favoris, ligne Default et fournisseur verrouillé.

Chaque composant de `src/components/ui` est exporté sous `@chef/ui/components/<nom>` (par exemple `@chef/ui/components/select`, `@chef/ui/components/dropdown-menu`). Les composants de surface (Dialog, Alert Dialog, Drawer, Popover, Hover Card, Tooltip, menus, Select, Combobox, Toast) rendent leur contenu dans un portail : les tests l'interrogent depuis `canvasElement.ownerDocument.body`, et attendent que le focus soit entré dans la surface avant d'y envoyer des touches. `Toast` (Base UI) et `Sonner` coexistent : Sonner reste le canal de notification du desktop, `Toast` est disponible pour une file gérée par `createToastManager`.

Adaptations locales au-delà du remplacement des icônes : `Tabs` et `ToggleGroup` transmettent `orientation` à Base UI pour que la navigation aux flèches suive l'orientation verticale ; `ComboboxInput` accepte `triggerLabel` et `clearLabel`, `ComboboxChip` accepte `removeLabel`, pour nommer leurs boutons à icône (valeurs par défaut en anglais) ; `Spinner` reste annoncé (`role="status"`) malgré le `aria-hidden` par défaut des icônes Central.

Les sources générées et `components.json` appartiennent au package. Storybook consomme les exports publics, sans alias de résolution spécial ni tokens dupliqués. Les compositions métier de Chef restent dans le renderer, pas dans les primitives.

### Inline Select

`@chef/ui/components/inline-select` exporte `InlineSelectTrigger`, un déclencheur de `Select` (Base UI) qui se lit comme un mot d'une phrase : il hérite de la police de son parent (titre, paragraphe) et affiche sa valeur en couleur primaire, soulignée en tirets pour signaler qu'elle est sélectionnable, sans chevron. Une surface primaire légère apparaît au survol et à l'ouverture, avec un léger `scale(0.98)` à l'appui (désactivé en mouvement réduit). Il se compose avec `Select`, `SelectValue`, `SelectContent` et `SelectItem` de `./select` ; préférer `alignItemWithTrigger={false}` pour ouvrir la liste sous la phrase. Le déclencheur garde le rôle `combobox` : le consommateur fournit son nom accessible (`aria-label`). La story **Inline Select / Headline** vérifie l'ouverture au clavier, la sélection et le retour du focus.

## Sources AgentUI

Les exports `@chef/ui/agentui/streaming-response`, `@chef/ui/agentui/agent-activity` et `@chef/ui/agentui/message-scroller` exposent les **composants publiés** et leurs types. Ils viennent des registres officiels [Streaming Response](https://www.agentui.pro/r/streaming-response.json), [Agent Activity](https://www.agentui.pro/r/agent-activity.json) et [Message Scroller](https://www.agentui.pro/r/message-scroller.json), relevés le 6 octobre 2026, pas d'une réimplémentation Chef. Les sources brutes [Streaming Response](https://www.agentui.pro/r/streaming-response/raw), [Agent Activity](https://www.agentui.pro/r/agent-activity/raw) et [Message Scroller](https://www.agentui.pro/r/message-scroller/raw) donnent les composants principaux ; les JSON contiennent aussi **tout** leur graphe d'import.

[agentui-registry.json](agentui-registry.json) conserve les SHA-256 des registres et de chaque fichier original. `src/components/agentui` contient les trois composants, `agent-disclosure`, `citations`, les lignes et types d'activité, `thinking-shimmer`, `text-shimmer`, `preview-rail`, ses hooks `use-dismiss`, `use-hover-gesture`, `use-tap-gesture`, `touch` et les courbes/springs d'origine. Les fichiers partagés sont réutilisés après comparaison de leurs hashes upstream ; `lib/utils.ts` utilise le `cn` existant, remplacement équivalent de `clsx` + `tailwind-merge`. Les autres imports deviennent relatifs.

Oxfmt normalise aussi les sources vendored selon le dépôt, sans remplacer leur implémentation ni leurs API. Les hashes de provenance désignent les octets **originaux publiés**, avant adaptation des imports, correctifs et formatage.

Les composants gardent leur disposition, icônes Lucide et paramètres publiés. Le thème Tailwind partagé fournit leurs tokens ; aucun preset ou composant Base UI n'est réécrit. Motion et Lucide sont de vraies dépendances du package. Le répertoire vendored bénéficie de la même exemption de règles de style que les sources de registre shadcn, sans exempter les stories ou consommateurs.

Adaptations locales à préserver lors d'une mise à jour :

- Les disclosures Sources et Activity et les actions de réponse sont instantanés au clavier ; les animations au pointeur conservent les courbes publiées. Le disclosure remet aussi à zéro son clip/transform lorsque le mouvement devient réduit ou instantané. Le pulse d'une étape active respecte `prefers-reduced-motion`.
- Les longues réponses, libellés d'activité et contenus textuels se replient au lieu de déborder ; les en-têtes ont une hauteur minimale plutôt que fixe. Le viewport d'une activité terminée et plafonnée est focalisable pour défiler au clavier. Le `inert`/`aria-hidden` publié empêche déjà le focus dans un disclosure fermé.
- Les lignes d'`AgentActivity` ne sont montées que lorsque le disclosure est ouvert ou en cours de fermeture : une activité repliée ne garde ni DOM, ni effets, ni animations de layout pour ses items, ce qui borne le coût d'un long transcript. Les lignes présentes au premier rendu conservent leur animation d'entrée ; celles montées par une ouverture ultérieure s'affichent sans la rejouer, et leur hauteur est mesurée avant le premier paint. Les stories **Working To Complete**, **Collapsed While Working** et **Completed** vérifient que les lignes repliées quittent le document.
- Le renderer passe son Markdown sûr dans `StreamingResponse.children` et dans les items `{ id, type: "text", content: ReactNode }` d'AgentActivity, sans nouvelle API de rendu. `showActions={false}` conserve la vraie surface de réponse sans inventer feedback, retry ou sources servis par le produit ; ces options publiées restent disponibles pour d'autres consommateurs.
- `MessageScroller` garde ses props et défauts upstream, notamment `smooth={true}`. Le renderer fournit `smooth={false}` pour le flux fréquent, des articles `data-slot="message"` avec `data-from="user"` ou `"assistant"` pour le rail, et les slots `viewportProps`/`contentProps` pour ses noms accessibles. `viewportRef` permet à **Jump to latest** de défiler instantanément ; le véritable événement de scroll reprend le suivi.
- La navigation `rail` reste disponible dès deux lignes `Message`, même sans débordement vertical ; ouvrir ou replier une activité ne conditionne plus sa présence. Son espace est réservé tant que ces messages existent. Sélectionner un message lorsque tout le transcript est visible conserve le suivi, sans faux retour au bord vivant à proposer.
- La molette montante, le toucher et les touches montantes du viewport (ArrowUp, PageUp, Home, Shift+Space) libèrent immédiatement le suivi et le garde programmatique, avant le prochain resize. Les touches des descendants restent à leurs contrôles. Le focus d’un descendant après navigation hors du seuil du bord vivant libère le même garde avant une reprise/redimensionnement ; le focus d’un contrôle au bord vivant conserve le suivi. `viewportProps.onFocusCapture` reste composé, sans nouvelle API ni second propriétaire. La story **Focused Descendants Preserve Reader Intent** révèle et focalise réellement une réponse antérieure, conserve son offset pendant croissance/resize, puis vérifie la croissance suivie après focus d’un contrôle final. Le viewport focalisable observe sa propre taille et celle du contenu ; les événements d'un ancêtre masqué/inert ou d'une hauteur nulle ne changent pas l'intention du lecteur. Au retour ou au redimensionnement, seul un lecteur déjà au bord vivant suit la nouvelle fin.
- Lorsqu'un hôte DOM stable est déplacé vers un parking masqué/inert, le navigateur peut remettre son scroll à zéro. Le composant retient le dernier offset visible et le restitue au retour d'un lecteur éloigné du bord vivant, sans réactiver le suivi. Une intention explicite au clavier, à la molette ou sur le rail abandonne cette restitution en attente. La story de restauration déplace réellement un portail entre son emplacement visible et son parking, puis ajoute du contenu pendant et après la fermeture.
- Le véritable `PreviewRail` conserve les aperçus, gestes pointeur/tactile et liens upstream. Son callback interne `onItemSelect` transmet facultativement l'événement comme second argument pour distinguer le clavier : sélection et aperçu clavier sont instantanés, y compris avec `smooth={true}`. Le mouvement réduit reste respecté. Les textes des aperçus se replient dans les panneaux étroits, sans hauteur fixe ni clamp ; leur conteneur `aria-hidden` est aussi `inert`, y compris pour un aperçu personnalisé.

[AGENTUI-NOTICE](AGENTUI-NOTICE) cite les documentations officielles qui déclarent MIT. Aucun avis complet ni titulaire n'était publié dans les fichiers récupérés ; les endpoints de licence testés répondaient 404, donc aucun copyright n'est inventé. Le packaging desktop copie cette provenance et les licences installées de Motion, Framer Motion, motion-dom, motion-utils, Lucide et tslib.

Les stories **Agents / Streaming Response**, **Agents / Agent Activity** et **Agents / Message Scroller** utilisent les exports publics et le thème actuel. La suite ciblée a passé **8 tests Chromium** : chunks réels de contenu, sources et disclosure d'activité au clavier, rail avec focus et sélection, position du lecteur conservée après croissance, resize/retour d'un transcript masqué et navigation clavier instantanée avec le défaut smooth. Typecheck, lint ciblé et build statique ont passé ; Vite signale seulement ses gros chunks. Le catalogue statique Message Scroller a été inspecté en clair/sombre, à 320 px et à un agrandissement CSS de 200 % avec mouvement réduit dans Chromium (distinct du zoom natif Electron). Outfit chargé, aperçu replié, focus clavier et absence de débordement horizontal ont été constatés ; le parcours produit et son zoom natif restent vérifiés séparément dans le desktop.

## Inventaire figé

[registry-inventory.json](registry-inventory.json) est l'inventaire de référence du registre officiel **base-nova**, relevé le 23 septembre 2026 : **61 entrées installables**, chacune attribuée à un seul ticket. Il contient les URL, SHA-256 des réponses et dépendances de registre par composant. Les 61 entrées sont installées et ont chacune une story `Primitives/<Nom>` dans `src/stories/<nom>.stories.tsx`.

| Ticket                                                | Famille                                          | Entrées |
| ----------------------------------------------------- | ------------------------------------------------ | ------: |
| [#19](https://github.com/Romariin/chef-new/issues/19) | Button et Toggle                                 |       2 |
| [#21](https://github.com/Romariin/chef-new/issues/21) | Saisie et sélection                              |      14 |
| [#22](https://github.com/Romariin/chef-new/issues/22) | Dialogues et menus                               |      11 |
| [#20](https://github.com/Romariin/chef-new/issues/20) | Présentation, navigation, agencement et feedback |      25 |
| [#23](https://github.com/Romariin/chef-new/issues/23) | Composants avancés et entrées restantes          |       9 |

**Native Select est exclu**, y compris s'il réapparaît comme dépendance indirecte ; **Select** (Base UI) est livré. L'entrée `form` du registre est un marqueur vide, sans fichiers ni dépendances : elle n'est pas un composant installable. Les blocs, templates, recettes documentaires et utilitaires ne sont pas des composants supplémentaires à inventer.

Pour régénérer ou mettre à jour un composant :

1. Consulter son entrée dans l'inventaire, ses dépendances et la variante Base UI. Le registre distant est mutable même avec une version du CLI fixée : comparer la réponse à son SHA-256 et expliciter toute évolution avant de changer le périmètre figé.
2. Utiliser le CLI **4.21.0** depuis ce workspace, avec la configuration existante. Prévisualiser l'ajout (`shadcn add <nom> --dry-run --diff`) avant de l'appliquer. Ne pas réinitialiser le preset ni forcer l'écrasement des adaptations : le CLI propose d'écraser des dépendances déjà présentes (par exemple `dropdown-menu` via `menubar`, `toggle` via `toggle-group`) pour une simple directive `"use client"`, refuser.
3. Remplacer les imports `lucide-react` par les icônes Central et les imports `#components/ui/<nom>.tsx` générés par des imports relatifs `./<nom>`, comme dans les sources existantes.
4. Ajouter l'export explicite et une story de composition utilisant cette interface. Ajouter des interactions `play` lorsqu'elles protègent une transition observable pertinente ; les variantes purement visuelles restent des stories de rendu, sans assertion artificielle. Ne pas exporter les stories, configurations ou chemins internes arbitraires.

Initialisation : `shadcn init --preset b37ZhrPZw --base base --no-monorepo --no-reinstall`, puis `shadcn add button toggle`. Les autres entrées ont été ajoutées avec `shadcn add <noms…>` en une passe, après vérification des SHA-256 de l'inventaire.
