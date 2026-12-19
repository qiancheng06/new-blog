package site.knotcloud.persona.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.*
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

@OptIn(ExperimentalCoroutinesApi::class)
class QuickAddTest {
  private val day = LocalDate.of(2032, 2, 29)

  @Test fun sharedLongTextAndModeFieldsSurviveSwitchingWithoutTruncation() {
    val editor = QuickAdd()
    val text = "第一行\n" + "很长的内容".repeat(300)
    editor.open(AddMode.Capture, day, text)
    editor.edit(editor.draft!!.copy(type = "journal", mode = AddMode.Event))
    val event = editor.draft!!.event.copy(tagId = "work", notes = "备注", last = day.plusDays(2))
    assertNotNull(editor.draft!!.problem())
    editor.edit(editor.draft!!.copy(event = event, mode = AddMode.Todo, due = day.minusYears(1)))
    assertNotNull(editor.draft!!.problem())
    editor.edit(editor.draft!!.copy(mode = AddMode.Capture))
    assertNull(editor.draft!!.problem())
    assertEquals(QuickDraft(AddMode.Capture, event, text, day.minusYears(1), "journal"), editor.draft)
    editor.dismiss()
    editor.open(AddMode.Event, day)
    assertEquals(QuickDraft(AddMode.Event, EventDraft(day)), editor.draft)
  }

  @Test fun validationIsSpecificToTheActiveMode() {
    val event = EventDraft(day, allDay = false, to = LocalTime.of(8, 0))
    val draft = QuickDraft(AddMode.Event, event, "标题")
    assertNotNull(draft.problem())
    assertNull(draft.copy(mode = AddMode.Todo).problem())
    assertNotNull(draft.copy(event = event.copy(allDay = true, notes = "a".repeat(501))).problem())
    assertEquals(day.plusDays(1), event.starting(day.plusDays(1)).last)
    val multi = event.copy(last = day.plusDays(2))
    assertEquals(multi.last, multi.starting(day.plusDays(1)).last)
    assertNull(draft.copy(event = multi, text = "a".repeat(80)).problem())
    assertNotNull(draft.copy(event = multi, text = "a".repeat(81)).problem())
    assertNull(draft.copy(mode = AddMode.Todo, text = "a".repeat(500)).problem())
  }

  @Test fun selectedCalendarDayNeverBecomesTodoDeadlineAndFailedSaveKeepsDraft() = runTest {
    Dispatchers.setMain(StandardTestDispatcher(testScheduler))
    try {
      val vm = CalendarViewModel(CalendarTest.Source())
      vm.show(CalendarPage(day))
      val sent = mutableListOf<TodoCreate>()
      val api = object : TodoApi {
        override suspend fun todos(limit: Int, offset: Int): TodoPage {
          if (sent.isNotEmpty()) throw java.io.IOException()
          return TodoPage(emptyList(), 0, limit, offset)
        }
        override suspend fun createTodo(value: TodoCreate): TodoResponse {
          sent.add(value)
          if (sent.size == 1) throw httpError(422)
          return TodoResponse("event", Todo("a", value.title, "open", value.dueDate))
        }
        override suspend fun changeTodo(id: String, value: TodoChange): TodoResponse = error("unexpected")
      }
      val todos = Todos(this) { api }
      todos.refresh()
      runCurrent()
      val editor = QuickAdd()
      fun save() = editor.save(vm, todos, null, true) { _, _, _ -> fail() }
      editor.open(AddMode.Todo, vm.state.value.page.date, "  ")
      save()
      assertFalse(editor.saving)
      assertNull(editor.draft!!.due)
      val today = LocalDate.of(2026, 12, 19)
      val draft = editor.draft!!.copy(text = "待办\n内容", due = today)
      editor.edit(draft)
      repeat(2) { save() }
      editor.dismiss()
      editor.edit(draft.copy(text = "丢失"))
      runCurrent()
      assertEquals(listOf(TodoCreate("待办\n内容", today.toString())), sent)
      assertEquals(draft, editor.draft)
      assertNotNull(editor.error)
      assertFalse(editor.saving)
      save()
      runCurrent()
      assertEquals(2, sent.size)
      assertNull(editor.draft)
      assertNotNull(editor.receipt)
      assertNotNull(todos.state.value.error) // Failed GET cannot turn the acknowledged create into a retry.
      vm.show(CalendarPage(day.plusMonths(1)))
      val active = todos.state.value.items.groups().active
      assertEquals(DueKind.Today, active.single().dueKind(today))
      assertEquals(day.plusMonths(1), vm.state.value.page.date)
    } finally { Dispatchers.resetMain() }
  }

  @Test fun unpairedSessionAllowsOnlyCaptureAndIgnoresStaleCompletion() = runTest {
    val editor = QuickAdd()
    val calendar = CalendarViewModel(CalendarTest.Source())
    val todos = Todos(this) { null }
    var callback: ((Throwable?) -> Unit)? = null
    fun save() = editor.save(calendar, todos, null, false) { type, text, done ->
      assertEquals("idea", type)
      assertEquals("分享\n内容", text)
      callback = done
    }
    editor.open(AddMode.Event, day, "分享\n内容")
    save()
    assertFalse(editor.saving)
    editor.edit(editor.draft!!.copy(mode = AddMode.Todo))
    save()
    assertFalse(editor.saving)
    editor.edit(editor.draft!!.copy(mode = AddMode.Capture, type = "idea"))
    save()
    assertTrue(editor.saving)
    editor.reset()
    editor.open(AddMode.Event, day)
    callback!!(null)
    assertNull(editor.receipt)
    assertEquals(AddMode.Event, editor.draft?.mode)
  }
}
