# Mealie · Your kitchen notebook

Save a family recipe, choose a meal for the week and add its ingredients to a shopping list. Keep separate households and cookbooks, or share a recipe using Mealie’s sharing controls.

Start on your primary PC. Open Mealie and sign in to your kitchen. In a **new, empty kitchen only**, Mealie’s initial login is `changeme@example.com` / `MyPassword`. Use first-time setup to replace the email and password before linking a browser. For a restored kitchen, use its existing account instead. Signing in to Nimi does not sign you in to Mealie. Choose **Recipes → Create** to enter a recipe yourself or import one from a website. Review the quantities and instructions before cooking. No model is needed for manual recipes, meal plans or lists.

AI-assisted imports need a text model configured for Mealie in Home. Photos and scanned pages need a text model that can read images; video without usable captions also needs transcription. Only send sources you are comfortable sharing with your selected model. A cloud model may receive the source text, images or audio. Importing a URL contacts the source website. AI output is not allergy, nutrition or food-safety advice.

**Using the Web companion:** Keep the primary PC online with Mealie open and signed in. Sign in to Nimi in the companion, connect the PC and confirm the Web source in Home. In Home’s integrations, allow only the kitchen operations you need. Request a kitchen link in the browser. On your PC choose **Link browser**, enter the code you just requested, then choose **Check approval** in the browser. The companion can read recipes, import pasted recipe text, plan dinner, add ingredients to an existing shopping list and read the list back if that operation is allowed. Create lists, edit recipes and manage backups in the full PC kitchen. Unlink browsers in the PC kitchen to revoke the link. If interrupted during a write, reconnect and check the kitchen before trying again.

Your kitchen stores recipes, images and backups on the PC, not on the hosted website. The default database is SQLite. Development and installed registrations use different kitchens; use Mealie’s backup and export features to move data. This fork is under development: do not rely on the browser companion or on a new installation as your only copy.

Original software by Hayden and the Mealie contributors, licensed under AGPL-3.0-only. [Mealie help](https://docs.mealie.io/) · [Source and support for this adaptation](https://github.com/nimiplatform/mealie)
