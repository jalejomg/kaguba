// Ejecuta crearFormularioSugerencias desde Google Apps Script.
// El identificador se guarda para reutilizar el formulario si vuelves a ejecutar la función.
function crearFormularioSugerencias() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const savedId = properties.getProperty('FORMULARIO_SUGERENCIAS_ID');
    const form = savedId
      ? FormApp.openById(savedId)
      : FormApp.create('Sugerencias para el Diccionario Kogui/Español');
    if (!savedId) properties.setProperty('FORMULARIO_SUGERENCIAS_ID', form.getId());

    form.setDescription('Propón una palabra o una traducción. Revisaremos la sugerencia antes de incorporarla al diccionario.');
    form.setCollectEmail(false);
    form.setLimitOneResponsePerUser(false);
    form.setConfirmationMessage('Gracias por tu sugerencia. La revisaremos antes de incorporarla al diccionario.');

    const wordTitle = 'Palabra en kogui';
    const meaningTitle = 'Significado o traducción en español';
    const commentsTitle = 'Comentarios adicionales (opcional)';
    const allowedTitles = [wordTitle, meaningTitle, commentsTitle];
    const items = form.getItems();
    if (items.some((item) => !allowedTitles.includes(item.getTitle())) ||
        new Set(items.map((item) => item.getTitle())).size !== items.length) {
      throw new Error('El formulario guardado contiene preguntas inesperadas. Revisa el formulario antes de continuar.');
    }

    function textItem(title, required, help) {
      const existing = form.getItems().find((item) => item.getTitle() === title);
      if (existing && existing.getType() !== FormApp.ItemType.TEXT) {
        throw new Error('Tipo de pregunta inesperado: ' + title);
      }
      const item = existing ? existing.asTextItem() : form.addTextItem();
      return item.setTitle(title).setRequired(required).setHelpText(help);
    }

    const word = textItem(wordTitle, true, 'Escribe la palabra que quieres añadir o cuya traducción deseas sugerir.');
    const meaning = textItem(meaningTitle, false, 'Escribe la traducción propuesta si la conoces.');
    const existingComments = form.getItems().find((item) => item.getTitle() === commentsTitle);
    if (existingComments && existingComments.getType() !== FormApp.ItemType.PARAGRAPH_TEXT) {
      throw new Error('Tipo de pregunta inesperado: ' + commentsTitle);
    }
    const comments = (existingComments ? existingComments.asParagraphTextItem() : form.addParagraphTextItem())
      .setTitle(commentsTitle).setRequired(false);

    if (form.supportsAdvancedResponderPermissions()) form.setPublished(true);
    form.setAcceptingResponses(true);

    const template = form.createResponse()
      .withItemResponse(word.createResponse('__KOGUI_WORD__'))
      .withItemResponse(meaning.createResponse('__KOGUI_MEANING__'))
      .withItemResponse(comments.createResponse('__KOGUI_COMMENTS__'))
      .toPrefilledUrl();

    console.log('Formulario para editar: ' + form.getEditUrl());
    console.log('Comprueba que el acceso de encuestados sea «Cualquier persona con el enlace».');
    console.log('Pega esta línea en src/suggestion-form-config.js:');
    console.log('window.KOGUI_SUGGESTION_FORM_TEMPLATE = ' + JSON.stringify(template) + ';');
  } finally {
    lock.releaseLock();
  }
}
