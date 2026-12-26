package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import retrofit2.HttpException
import java.time.OffsetDateTime

internal data class StudyState(
  val dates: StudyDates? = null,
  val overview: StudyOverview? = null,
  val maimemo: MaimemoDisplay? = null,
  val wordHint: String? = null,
  val day: StudyDay? = null,
  val unsupported: Boolean = false,
  val loading: Boolean = false,
  val writing: Boolean = false,
  val readError: String? = null,
  val message: String? = null,
  val draft: BlockDraft? = null,
  val conflicts: List<StudyConflict> = emptyList(),
  val preview: GeneratedSchedule? = null,
  val focusId: String? = null,
  val outline: Outline? = null, val outlineError: String? = null, val readingTree: Boolean = false,
  val vocab: VocabPlan? = null, val vocabError: String? = null, val readingVocab: Boolean = false,
  val diagnosis: Diagnosis? = null, val readingDiagnosis: Boolean = false,
) {
  val current get() = dates?.resolved(overview)
  val focus get() = overview?.subjects?.filterNot { it.archived }?.let { subjects ->
    subjects.find { it.id == focusId } ?: subjects.find { it.activationState == "active" } ?: subjects.firstOrNull()
  }
  val ready get() = overview != null && !loading && !writing && readError == null
  val showMaimemo get() = maimemo != null || wordHint != null
}

internal class Study(private val scope: CoroutineScope, private var api: StudyApi?) {
  private val ui = MutableStateFlow(StudyState())
  val state = ui.asStateFlow()
  private var read: Job? = null
  private var progressRead: Job? = null
  private var treeRead: Job? = null
  private var vocabRead: Job? = null
  private var diagnosisRead: Job? = null
  private var detailsOpened = false
  private var wordRevision = 0
  private var action: Job? = null
  private var overlapping: BlockWrite? = null

  fun clear() {
    api = null
    reset()
  }

  private fun reset(unsupported: Boolean = false) {
    read?.cancel()
    progressRead?.cancel()
    action?.cancel()
    treeRead?.cancel()
    vocabRead?.cancel()
    diagnosisRead?.cancel()
    detailsOpened = false
    overlapping = null
    ui.value = StudyState(unsupported = unsupported)
  }

  fun show(dates: StudyDates, refresh: Boolean = false) = load(dates, refresh, manual = refresh)

  private fun load(dates: StudyDates, refresh: Boolean, manual: Boolean) {
    val client = api ?: return
    val previous = ui.value
    if (!refresh && (previous.unsupported || dates == previous.dates)) return
    read?.cancel()
    val sameToday = previous.dates?.today == dates.today && previous.dates.server == dates.server
    val sameSelection = dates == previous.dates
    val sameCalendar = previous.dates?.naturalDay == dates.naturalDay
    val revision = wordRevision
    ui.value = previous.copy(
      vocab = previous.vocab.takeIf { sameToday },
      diagnosis = previous.diagnosis.takeIf { sameToday },
      dates = dates, overview = previous.overview.takeIf { sameToday },
      maimemo = previous.maimemo.takeIf { sameToday },
      wordHint = previous.wordHint.takeIf { sameToday },
      day = previous.day.takeIf { sameSelection }, unsupported = false,
      preview = previous.preview.takeIf { sameToday }, loading = true, readError = null,
      message = previous.message.takeIf { sameSelection || previous.draft != null },
    )
    if (!sameToday || manual) {
      loadProgress(manual)
      if (detailsOpened) {
        diagnose(manual)
        if (!previous.writing) readVocab(manual)
      }
    }
    // A write refreshes the latest selection, even if the user changed days in flight.
    if (previous.writing) return
    read = scope.launch {
      try {
        val cached = ui.value.overview?.takeUnless { refresh || !sameCalendar || !sameToday || previous.loading || previous.readError != null }
        // Older services default to the civil date and omit currentStudyDate.
        val overview = cached ?: client.studyOverview().let {
          if (it.currentStudyDate == null && dates.today.plusDays(1) == dates.naturalDay)
            client.studyOverview(dates.today.toString()) else it
        }
        ensureActive()
        val today = StudyDay(overview.todayBlocks, overview.todayCourses).validated()
        // A concurrent dedicated response (including zero) wins over the overview snapshot.
        if (cached == null && revision == wordRevision) {
          ui.value = ui.value.copy(wordHint = overview.maimemo?.carryover?.hint)
        }
        val current = dates.resolved(overview)
        if (previous.current?.today != current.today) ui.value = ui.value.copy(preview = null)
        val day = if (dates.selected == current.today && dates.selected == dates.naturalDay &&
          dates.range.first == dates.range.last) today else {
          ui.value = ui.value.copy(overview = overview)
          val range = dates.range
          client.studyBlocks(range.first.toString(), range.last.toString()).validated()
        }
        ensureActive()
        ui.value = ui.value.copy(overview = overview, day = day, loading = false)
        if (detailsOpened && cached == null && (!sameToday || refresh || ui.value.focus?.id != previous.focus?.id)) readTree()
      } catch (error: Exception) {
        ensureActive()
        if (error is HttpException && error.code() == 404) reset(unsupported = true)
        else ui.value = ui.value.copy(loading = false, readError = error.apiMessage())
      }
    }
  }

  fun retryProgress() = loadProgress(true)

  private fun loadProgress(force: Boolean) {
    val client = api ?: return
    progressRead?.cancel()
    progressRead = scope.launch {
      val display = try {
        val result = client.maimemo(if (force) 1 else null)
        ensureActive()
        if (result.carryover != null) {
          wordRevision++
          ui.value = ui.value.copy(wordHint = result.carryover.hint)
        } else if (ui.value.overview?.maimemo?.carryover == null) {
          ui.value = ui.value.copy(wordHint = null)
        }
        result.display()
      } catch (error: Exception) {
        ensureActive()
        when ((error as? HttpException)?.code()) {
          404 -> null
          429 -> progressFailure("rate_limited")
          401, 403 -> progressFailure("unauthorized")
          else -> progressFailure("error")
        }
      }
      ensureActive()
      ui.value = ui.value.copy(maimemo = display)
    }
  }

  private fun reloadPlan() {
    ui.value.dates?.let { load(it, refresh = true, manual = false) }
  }

  fun refresh() {
    ui.value.dates?.let { show(it, refresh = true) }
  }

  fun stage(value: String) = perform { patchPlan(StageChange(value)); null }

  fun carry(block: PendingBlock, action: CarryAction) {
    if (ui.value.overview?.pending?.blocks?.contains(block) != true) return
    val today = ui.value.current?.today ?: return
    perform(carryover = true) {
      carryBlock(block.id, CarryRequest(action.wire, today.toString().takeIf { action == CarryAction.Reschedule }))
      "已${action.label} · ${block.title}"
    }
  }

  fun carryAll() {
    val blocks = ui.value.overview?.pending?.blocks ?: return
    val today = ui.value.current?.today ?: return
    perform(carryover = true) {
      val result = carryBatch(BatchRequest(today.toString(), blocks.map { it.id }))
      val titles = blocks.associate { it.id to it.title }
      buildString {
        append("已顺延 ${result.rescheduledCount} 项，未安排 ${result.unplacedCount} 项")
        for (item in result.unplaced) append("\n${titles[item.id] ?: item.id}：${item.reason}")
      }
    }
  }

  fun openDetails() {
    if (detailsOpened || api == null) return
    detailsOpened = true
    readTree()
    diagnose(false)
    readVocab()
  }

  fun readVocab(force: Boolean = false) {
    val client = api ?: return
    vocabRead?.cancel()
    ui.value = ui.value.copy(readingVocab = true, vocabError = null)
    vocabRead = scope.launch {
      try {
        val result = client.vocabPlan(if (force) 1 else null)
        ensureActive()
        ui.value = ui.value.copy(
          vocab = result.takeIf { it.config != null || it.todayPlan != null }, readingVocab = false,
        )
        // Settlement can change today's check-in and the outline after the first overview.
        if (result.todayPlan != null && !ui.value.writing) reloadPlan()
      } catch (error: Exception) {
        ensureActive()
        val message = if ((error as? HttpException)?.code() == 404) null else error.apiMessage()
        ui.value = ui.value.copy(vocab = null, readingVocab = false, vocabError = message)
      }
    }
  }

  fun saveVocab(change: VocabChange) {
    if (ui.value.readingVocab || ui.value.vocab?.config == null) return
    perform(vocab = true) {
      val receipt = updateVocabPlan(change)
      currentCoroutineContext().ensureActive()
      ui.value = ui.value.copy(vocab = receipt, vocabError = null)
      if (receipt.config == null || receipt.todayPlan == null) readVocab()
      "已提交词汇设置"
    }
  }

  fun diagnose(force: Boolean) {
    val client = api ?: return
    diagnosisRead?.cancel()
    ui.value = ui.value.copy(readingDiagnosis = true)
    diagnosisRead = scope.launch {
      val result = client.fetchDiagnosis(force) { ui.value = ui.value.copy(diagnosis = null) }
      ensureActive()
      ui.value = ui.value.copy(diagnosis = result, readingDiagnosis = false)
    }
  }

  fun focus(subject: StudySubject) {
    if (subject == ui.value.focus || !ui.value.ready || subject.archived) return
    ui.value = ui.value.copy(focusId = subject.id)
    readTree()
  }

  fun readTree() {
    val client = api ?: return
    val id = ui.value.focus?.id ?: return
    treeRead?.cancel()
    ui.value = ui.value.copy(outline = ui.value.outline?.takeIf { it.subjectId == id },
      outlineError = null, readingTree = true)
    treeRead = scope.launch {
      try {
        val result = client.outline(id)
        ensureActive()
        check(result.subjectId == id)
        ui.value = ui.value.copy(outline = result, readingTree = false)
      } catch (error: Exception) {
        ensureActive()
        val message = if ((error as? HttpException)?.code() == 404) "服务暂不支持此大纲" else error.apiMessage()
        ui.value = ui.value.copy(outline = null, outlineError = message, readingTree = false)
      }
    }
  }

  fun activate(subject: StudySubject, value: String) {
    if (subject != ui.value.focus || subject.activationState == value) return
    perform(tree = true) { patchSubject(subject.id, ActivationChange(value)); null }
  }

  fun node(id: String?, change: NodeChange?) {
    val state = ui.value
    val tree = state.outline ?: return
    if (state.readingTree || tree.subjectId != state.focus?.id) return
    perform(tree = true) {
      when {
        id == null && change != null -> addNode(change.copy(subjectId = tree.subjectId))
        id != null && change != null -> patchNode(id, change)
        id != null -> deleteNode(id)
      }
      null
    }
  }

  fun preview(week: Boolean) {
    val dates = ui.value.current ?: return
    val request = dates.preview(week)
    perform(preview = true) {
      val result = generate(request)
      check(result.dryRun && result.startDate == request.startDate && result.endDate == request.endDate)
      if (ui.value.current?.today == dates.today) ui.value = ui.value.copy(preview = result)
      null
    }
  }

  fun cancelPreview() {
    ui.value = ui.value.copy(preview = null)
  }

  fun confirm() {
    val preview = ui.value.preview ?: return
    if (preview.blocks.isEmpty() || !ui.value.ready) return
    cancelPreview()
    perform {
      val saved = generate(GenerateRequest(preview.startDate, preview.endDate, false))
      check(!saved.dryRun)
      "已排 ${saved.blocks.size} 块 · ${saved.generatedMinutes} 分钟"
    }
  }

  fun edit(draft: BlockDraft?) {
    if (ui.value.writing) return
    overlapping = null
    ui.value = ui.value.copy(draft = draft, conflicts = emptyList(), message = null)
  }

  fun save() {
    val draft = ui.value.draft ?: return
    val request = draft.request(ui.value.dates?.server ?: return) ?: return
    saveBlock(draft, request)
  }

  fun forceOverlap() {
    val draft = ui.value.draft ?: return
    val request = overlapping ?: return
    if (ui.value.conflicts.isNotEmpty()) saveBlock(draft, request.copy(allowOverlap = true))
  }

  fun status(block: StudyBlock, status: String) {
    if (block.id == null || block.status == status || (ui.value.day?.blocks?.contains(block) != true &&
        ui.value.overview?.todayBlocks?.contains(block) != true)) return
    val request = BlockWrite(status = status)
    if (block.status == "skipped" && status == "scheduled") saveBlock(BlockDraft.edit(block, reopen = true), request)
    else perform(record = true) { patchBlock(block.id, request); null }
  }

  fun delete(block: StudyBlock) {
    val id = block.id ?: return
    perform(record = true) {
      check(deleteBlock(id).deleted)
      "已删除学习块"
    }
  }

  private fun saveBlock(draft: BlockDraft, request: BlockWrite) {
    val id = draft.original?.id
    perform(record = id != null, draft = draft, request = request) {
      if (id == null) createBlock(request) else patchBlock(id, request)
      "已保存学习块 · ${draft.date}"
    }
  }

  private fun perform(
    vocab: Boolean = false, tree: Boolean = false, record: Boolean = false, preview: Boolean = false, carryover: Boolean = false,
    draft: BlockDraft? = null, request: BlockWrite? = null,
    work: suspend StudyApi.() -> String?,
  ) {
    val client = api ?: return
    if (!ui.value.ready || ui.value.preview != null) return
    overlapping = null
    ui.value = ui.value.copy(writing = true, message = null, conflicts = emptyList())
    action = scope.launch {
      try {
        val message = client.work()
        ensureActive()
        ui.value = ui.value.copy(writing = false, draft = null, message = message)
        if (!preview || ui.value.loading) reloadPlan()
      } catch (error: Exception) {
        ensureActive()
        val code = (error as? HttpException)?.code()
        // Shared Mobile router's missing route, distinct from an individual record disappearing.
        if (!vocab && !tree && !carryover && error is HttpException && code == 404 && (!record || error.apiErrorCode() == "not found")) {
          reset(unsupported = true)
          return@launch
        }
        val conflicts = if (error is HttpException && code == 409 && draft != null && request != null &&
          request.allowOverlap != true) error.overlaps() else emptyList()
        if (conflicts.isNotEmpty()) overlapping = request
        val uncertain = !preview && error.uncertainWrite()
        if (vocab && (uncertain || code == 404)) readVocab()
        val message = when {
          vocab && code == 404 -> "服务暂不支持修改词汇计划。"
          tree && code == 409 -> "大纲已变更，删除模块前请先删除章节。"
          tree && code == 404 -> "大纲记录或接口不可用，请核对刷新结果。"
          carryover && code == 404 -> "服务暂不支持弹性补学或记录已不存在，已请求刷新。"
          carryover && error is HttpException && code == 409 -> when (error.apiErrorCode()) {
            "overlap" -> "今日时段有冲突，请调整计划后再顺延。"
            "目标日可用空档不足，请改选日期或手动调整时间" -> "今日可用空档不足，请调整计划后再顺延。"
            "只能处理已过期且未完成的学习块" -> "学习块已处理或尚未结束，请勿重复操作。"
            else -> "今日无足够空档、时段冲突或学习块已处理，请核对刷新后的计划。"
          }
          conflicts.isNotEmpty() -> "时段有冲突，请调整时间或确认重叠。"
          code == 404 -> "这条记录已不存在，已请求刷新。"
          code == 409 -> "学习计划有变动，请核对刷新后的内容。"
          uncertain -> "写入结果未知，请先核对刷新后的计划。"
          else -> error.apiMessage()
        }
        ui.value = ui.value.copy(
          writing = false, conflicts = conflicts, message = message,
          vocabError = if (vocab) message else ui.value.vocabError,
          draft = when {
            conflicts.isNotEmpty() -> draft
            code == 404 || uncertain -> null
            else -> ui.value.draft
          },
        )
        if (ui.value.loading || uncertain || code == 404 || (code == 409 && conflicts.isEmpty())) reloadPlan()
      }
    }
  }
}

internal enum class CarryAction(val wire: String, val label: String) {
  Reschedule("reschedule", "顺延今日"), Complete("complete", "补完"), Dismiss("dismiss", "放下")
}

private fun StudyDay.validated() = apply {
  require(blocks.all { it.id != null && validInterval(it.startsAt, it.endsAt) })
  require(courses.all { validInterval(it.startsAt, it.endsAt) })
}

private fun validInterval(from: String, to: String) = OffsetDateTime.parse(to).isAfter(OffsetDateTime.parse(from))

private fun HttpException.overlaps(): List<StudyConflict> = runCatching {
  val body = response()?.errorBody()?.string() ?: return emptyList()
  createJson().decodeFromString<StudyError>(body).conflicts.filter {
    it.type in setOf("course", "calendar", "block") && it.id.isNotBlank() && validInterval(it.startsAt, it.endsAt)
  }
}.getOrDefault(emptyList())
