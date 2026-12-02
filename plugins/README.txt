플러그인 넣는 곳 / Put plugins here

플러그인은 이 폴더 안에 "폴더째" 넣습니다 (plugins/<아무 이름>/plugin.json 이 있어야 합니다). 폴더 이름은 마음대로 해도 됩니다: 프로그램은 이 폴더의 모든 폴더에서 plugin.json을 읽고, 플러그인의 이름표(id)는 plugin.json 안의 "id"(20자 이상)입니다.
넣은 뒤 옵션 창의 플러그인 탭에서 목록을 새로 읽고, 요청하는 권한을 확인한 다음 켜세요.

- 믿을 수 있는 곳에서 받은 플러그인만 넣으세요. 플러그인은 격리된 곳에서 실행되고 허용한 일만 할 수 있지만, 허용한 권한(인터넷 접속, 채팅창에 글 넣기 등)은 쓸 수 있습니다.
- 같은 id의 플러그인이 폴더 두 개에 있으면(새 버전을 다른 이름의 폴더에 풀었을 때 등) **둘 다 켜지지 않고** 옵션에 그 이유가 나옵니다. 하나만 남기고 지우세요. 폴더 이름을 바꿔도 같은 플러그인으로 이어지고 설정도 그대로입니다.
- 플러그인이 저장하는 데이터는 그 플러그인 폴더 안(user 폴더)에 쌓입니다. 플러그인 폴더를 지우면 함께 지워집니다. 새 버전을 덮어쓰기(폴더 복사)할 때는 user 폴더가 남습니다. 다른 사람에게 줄 때는 user 폴더를 빼세요.
- 이 폴더의 플러그인은 프로그램과 함께 배포되지 않습니다.

Put each plugin in this folder as a folder of its own (plugins/<any name>/plugin.json must exist). The name of the folder does not matter: the program reads plugin.json in every folder here, and the identity of a plugin is the "id" in its plugin.json (at least 20 characters).
Then read the list again in the Plugins tab of the options window, look at the permissions it asks for, and turn it on.

- Only add plugins from a source you trust. A plugin runs in an isolated place and can only do what you allow, but the permissions you allow (internet access, putting lines into the chat ...) can be used.
- If the same id is in two folders (for example a new version unpacked under another folder name), **neither runs** and the options say why. Keep one and remove the other. Renaming a folder keeps it the same plugin, with its settings.
- The data a plugin saves is kept in the plugin's own folder (the user folder). Deleting the plugin folder deletes it too. Copying a new version over the folder keeps the user folder. Leave the user folder out when you give the plugin to someone.
- The plugins in this folder are not part of the program.
