package site.knotcloud.persona.knowledge

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.*
import retrofit2.HttpException
import site.knotcloud.persona.data.apiMessage
import site.knotcloud.persona.data.uncertainWrite

internal data class Library(
  val open: Boolean = false,
  val busy: Boolean = false,
  val loaded: Boolean = false,
  val filters: Filters = Filters(),
  val page: KnowledgePage = KnowledgePage(emptyList(), emptyList()),
  val question: String? = null,
  val answer: KnowledgeAnswer? = null,
  val selected: KnowledgeCard? = null,
  val draft: ArchiveDraft? = null,
  val conflict: KnowledgeCard? = null,
  val markdown: String? = null,
  val notice: String? = null,
  val error: String? = null,
) {
  val editing get() = draft != null
  val detail get() = editing || selected != null
  val canSave get() = loaded && !busy && conflict == null && draft != null &&
    (selected == null || draft.title.isNotBlank() && draft != selected.draft())
}

// One foreground operation per library. Closing or replacing a binding cancels its response owner.
internal class Knowledge(private val scope: CoroutineScope, private var api: KnowledgeApi?) {
  private val ui = MutableStateFlow(Library())
  val state = ui.asStateFlow()
  private var job: Job? = null

  fun clear() {
    api = null
    job?.cancel()
    ui.value = Library()
  }

  fun close() {
    if (ui.value.busy) return
    ui.value = Library()
  }

  fun open(draft: ArchiveDraft? = null) {
    if (ui.value.open) return
    if (draft != null && safeArticle(draft.url) == null) return
    ui.value = Library(open = true, draft = draft)
    refresh()
  }

  private fun request(write: Boolean = false, work: suspend KnowledgeApi.(Library) -> Library) {
    val old = ui.value
    if (!old.open || old.busy) return
    val client = api ?: run {
      ui.value = old.copy(error = "请先在 Settings 配对，再保存到知识库。")
      return
    }
    val current = old.copy(error = null, notice = null)
    ui.value = current.copy(busy = true)
    job = scope.launch {
      val result = runCatching { client.work(current) }
      ensureActive()
      ui.value = result.getOrElse { error ->
        val code = (error as? HttpException)?.code()
        when {
          code == 401 || code == 403 -> Library(open = true, error = error.apiMessage())
          code == 404 && !current.loaded -> current.copy(error = "当前服务暂不支持知识库，请升级服务。")
          code == 404 -> current.copy(error = "记录已移除或服务不支持此操作，请刷新。")
          write && (error.uncertainWrite() || code == null) ->
            current.copy(error = "保存结果未确认，草稿仍在。请联网刷新核对。")
          else -> current.copy(error = error.apiMessage())
        }
      }
    }
  }

  private suspend fun KnowledgeApi.page(filters: Filters): KnowledgePage {
    val page = knowledgeItems(filters.query.trim().ifEmpty { null }, filters.category,
      filters.tag.trim().ifEmpty { null }, filters.day?.toString())
    page.items.forEach { it.checked() }
    require(page.items.distinctBy { it.id }.size == page.items.size)
    return page
  }

  fun refresh(filters: Filters = ui.value.filters) = request { old ->
    val page = page(filters)
    val item = old.selected
    val latest = item?.let { here ->
      page.items.find { it.id == here.id } ?: if (old.editing) knowledgeItem(here.id).item.checked(here.id) else null
    }
    val updated = old.copy(loaded = true, filters = filters, page = page, markdown = null)
    when {
      item == null -> updated
      old.editing && latest != null && latest.revision != item.revision ->
        updated.copy(conflict = latest, notice = "其他设备已更新，请核对草稿。")
      old.editing -> updated
      else -> updated.copy(selected = latest)
    }
  }

  fun askMode(value: Boolean) {
    val old = ui.value
    if (!old.busy && !old.editing) ui.value = old.copy(question = if (value) "" else null,
      answer = null, selected = null, markdown = null, error = null, notice = null)
  }

  fun ask(question: String) {
    if (question.isBlank() || ui.value.editing || ui.value.question == null) return
    request { old ->
      val answer = askKnowledge(buildJsonObject { put("question", question.trim()) })
      old.copy(question = question, answer = answer, selected = null, markdown = null)
    }
  }

  fun select(id: String) {
    if (ui.value.editing) return
    request { old -> old.copy(selected = knowledgeItem(id).item.checked(id), markdown = null) }
  }

  fun back() {
    val old = ui.value
    if (old.busy) return
    ui.value = old.copy(selected = if (old.editing) old.conflict ?: old.selected else null,
      draft = null, conflict = null, markdown = null, notice = null, error = null)
    if (!ui.value.detail && ui.value.question == null) refresh()
  }

  fun edit(value: ArchiveDraft) {
    val old = ui.value
    val base = old.draft ?: old.selected?.draft() ?: return
    if (!old.busy && base.url == value.url && base.videoId == value.videoId) {
      ui.value = old.copy(draft = value, markdown = null, notice = null)
    }
  }

  fun save(extract: Boolean = false) {
    val old = ui.value
    val draft = old.draft ?: return
    if (!old.canSave && !(extract && old.loaded && old.conflict == null && old.selected != null)) return
    if (extract && draft.content.isNotBlank()) return
    request(write = true) { current ->
      val item = current.selected
      val body = draft.body(item, extract)
      if (item == null) {
        val receipt = archive(body)
        current.saved(receipt.item.checked(), if (receipt.created) "已存入知识库" else "已在知识库，保留了原记录。")
      } else reviseOrRefresh(current, item) {
        val saved = revise(item.id, body).item.checked(item.id)
        require(saved.revision > item.revision)
        current.saved(saved, "修改已保存")
      }
    }
  }

  private fun Library.saved(item: KnowledgeCard, message: String) = copy(
    selected = item, draft = null, conflict = null, notice = message, answer = null, markdown = null,
    page = page.copy(items = if (filters == Filters() && page.items.none { it.id == item.id })
      listOf(item) + page.items else page.items.map { if (it.id == item.id) item else it }),
  )

  private suspend fun KnowledgeApi.reviseOrRefresh(
    current: Library, item: KnowledgeCard, change: suspend () -> Library,
  ): Library = try {
    change()
  } catch (error: HttpException) {
    if (error.code() != 409) throw error
    val latest = knowledgeItem(item.id).item.checked(item.id)
    if (current.editing) current.copy(conflict = latest, notice = "其他设备已更新，请核对草稿。")
    else current.saved(latest, "资料已更新，未删除。请核对最新版本。")
  }

  // Explicit reconciliation keeps local edits only on fields touched since the old revision.
  fun reconcile() {
    val old = ui.value
    val base = old.selected?.draft() ?: return
    val draft = old.draft ?: return
    val latest = old.conflict ?: return
    if (old.busy) return
    val merged = latest.draft().let {
      it.copy(title = if (base.title == draft.title) it.title else draft.title,
        tags = if (base.tags == draft.tags) it.tags else draft.tags,
        content = if (base.content == draft.content) it.content else draft.content,
        note = if (base.note == draft.note) it.note else draft.note,
        category = if (base.category == draft.category) it.category else draft.category)
    }
    ui.value = old.copy(selected = latest, draft = merged, conflict = null, notice = "草稿已合并，请检查后保存。")
  }

  fun remove() {
    val item = ui.value.selected ?: return
    if (ui.value.editing) return
    request(write = true) { current ->
      reviseOrRefresh(current, item) {
        forget(item.id, item.revision)
        current.copy(selected = null, markdown = null, answer = null, question = null, notice = "已删除资料",
          page = current.page.copy(items = current.page.items.filterNot { it.id == item.id }))
      }
    }
  }

  fun category(id: String?, name: String?, parent: String?) {
    if (name != null && name.isBlank() || id == null && name == null) return
    request(write = true) { old ->
      val categories = old.page.categories
      if (name == null) {
        removeCategory(requireNotNull(id))
        old.copy(page = old.page.copy(categories = categories.filterNot { it.id == id }.map {
          if (it.parentId == id) it.copy(parentId = null) else it
        }, items = old.page.items.map { if (it.categoryId == id) it.copy(categoryId = null) else it }),
          filters = old.filters.copy(category = old.filters.category.takeUnless { it == id }),
          notice = "分类已删除，资料保留。")
      } else {
        val body = buildJsonObject { put("name", name.trim()); put("parentId", parent) }
        val category = (if (id == null) addCategory(body) else changeCategory(id, body)).category
        old.copy(page = old.page.copy(categories = categories.filterNot { it.id == category.id } + category),
          draft = old.draft?.copy(category = category.id), notice = "分类已保存")
      }
    }
  }

  fun showMarkdown() {
    val item = ui.value.selected ?: return
    request { old ->
      val text = markdown(item.id).use {
        require(it.contentType()?.let { type -> type.type == "text" && type.subtype == "markdown" } == true)
        it.string()
      }
      old.copy(markdown = text)
    }
  }

  fun hideMarkdown() { ui.value = ui.value.copy(markdown = null) }
}
