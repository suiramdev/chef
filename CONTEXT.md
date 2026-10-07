# Chef

Chef organise le travail local en Projects, composés des dépôts nécessaires à un même objectif.

## Language

**Project** :
Un groupe nommé de zéro ou plusieurs Repositories, par exemple un produit regroupant ses dépôts client et API. Un Project vide est valide ; son identité ne dépend d’aucun dépôt ni compte de forge.
_Avoid_ : dépôt, Repository, worktree

**Repository** :
Un dépôt Git logique rattaché à un Project, avec un checkout local utilisable. Les sous-dossiers, liens symboliques et worktrees du même dépôt représentent le même Repository dans un Project ; le dépôt peut être rattaché à plusieurs Projects sans déplacement.
_Avoid_ : Project, dossier de projet

**Forge account** :
L’identité d’un propriétaire de Repository sur une forge, lorsqu’elle est connue. Les Repositories d’un Project peuvent appartenir à des comptes ou forges différents.
_Avoid_ : compte du Project

**Agent account** :
Un profil local nommé ou une connexion d’un moteur d’agent. Le profil par défaut utilise la configuration native héritée ; un profil Claude additionnel possède un répertoire natif canonique et immuable, sans copier les identifiants du parent. Renommer un compte conserve son identité ; retirer un profil inutilisé du registre conserve ses fichiers natifs. Les Threads agents conservent l’identité de leur compte, distincte de leur session native.
_Avoid_ : compte du Project, moteur sélectionné comme identité de compte

**Thread** :
Une conversation de travail appartenant à un Project, menée avec un Agent account et pouvant utiliser zéro, un ou plusieurs Repositories dans leurs checkouts locaux ou worktrees. Son compte ne change pas lors d’une modification ordinaire ; les Threads terminaux historiques n’ont pas de compte.
_Avoid_ : trade, checkout, worktree, Repository

**Session** :
Un panneau de travail restaurable dans un Thread.

**Run** :
Une exécution d’agent ; un sous-agent est un Run lié à un Run parent.

**Usage limit** :
Un état d’usage rapporté par un Agent account pour une fenêtre donnée, distinct du coût d’un Run et de sa connexion. Une limite atteinte peut fournir une heure de reprise ; une connexion prête ne garantit pas un usage encore disponible.
_Avoid_ : quota déduit d’une erreur API, coût comme limite d’usage

**Tool activity** :
L’activité observée d’un appel d’outil appartenant à un Run, de sa préparation à son résultat lorsqu’il est connu. Elle décrit une opération réelle, distincte d’une tâche déléguée, de la préparation du Run et du raisonnement privé de l’agent.

**Machine** :
Une instance locale de Chef et ses capacités disponibles.
