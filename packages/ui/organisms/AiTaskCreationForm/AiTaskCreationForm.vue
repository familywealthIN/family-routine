<template>
  <div v-if="taskData" class="task-creation-form">
    <AtomDivider class="my-4" />

    <!-- Success Message -->
    <AtomAlert v-if="taskSuccess" type="success" dismissible @click="$emit('dismiss-success')">
      Task successfully created!
    </AtomAlert>

    <!-- Task Information Card - TickTick Style -->
    <div class="task-card-compact">
      <!-- Editable Task Title (Large, Bold) -->
      <AtomTextField
        :value="taskData.title"
        @input="updateField('title', $event)"
        placeholder="Task name"
        solo
        flat
        hide-details
        class="task-title-input"
      />

      <!-- Editable Task Description with Markdown -->
      <div class="task-description-editor">
        <markdown-editor
          :value="taskData.description"
          @input="updateField('description', $event)"
          variant="compact"
          :configs="editorConfig"
        />
      </div>
    </div>

    <!-- Related tasks timeline -->
    <AtomFlex xs12 d-flex v-if="selectedGoalRef">
      <related-tasks-timeline :tasks="relatedTasks" />
    </AtomFlex>
  </div>
</template>

<script>
import { MarkdownEditor } from '@routine-notes/markdown-editor';
import RelatedTasksTimeline from '../../molecules/RelatedTasksTimeline/RelatedTasksTimeline.vue';
import { relatedGoalTasks } from '../../utils/relatedGoalTasks';
import {
  AtomAlert,
  AtomDivider,
  AtomFlex,
  AtomTextField,
} from '../../atoms';

export default {
  name: 'OrganismAiTaskCreationForm',
  components: {
    AtomAlert,
    AtomDivider,
    AtomFlex,
    AtomTextField,
    RelatedTasksTimeline,
    MarkdownEditor,
  },
  props: {
    taskData: {
      type: Object,
      default: null,
    },
    taskSuccess: {
      type: Boolean,
      default: false,
    },
    saving: {
      type: Boolean,
      default: false,
    },
    loading: {
      type: Boolean,
      default: false,
    },
    goalItemsRef: {
      type: Array,
      default: () => [],
    },
    tasklist: {
      type: Array,
      default: () => [],
    },
    routines: {
      type: Array,
      default: () => [],
    },
    relatedGoalsData: {
      type: Array,
      default: () => [],
    },
    // Props from GoalTaskToolbar
    selectedDate: {
      type: String,
      default: '',
    },
    selectedTaskRef: {
      type: String,
      default: null,
    },
    selectedGoalRef: {
      type: String,
      default: null,
    },
    promptTags: {
      type: Array,
      default: () => [],
    },
  },
  data() {
    return {
      // Overrides for the MarkdownEditor's "compact" variant.
      editorConfig: {
        minHeight: '80px',
        maxHeight: '200px',
        placeholder: 'Description',
      },
    };
  },
  computed: {
    relatedTasks() {
      // No `date` here: this form has no viewed date, so it shows every date
      // for the ref rather than hiding later ones.
      return relatedGoalTasks(this.relatedGoalsData, { goalRef: this.selectedGoalRef });
    },
    isValid() {
      return !!(this.taskData && this.taskData.title && this.taskData.description);
    },
  },
  watch: {
    isValid: {
      handler(newVal) {
        this.$emit('update:valid', newVal);
      },
      immediate: true,
    },
  },
  methods: {
    updateField(field, value) {
      this.$emit('update-task-data', {
        ...this.taskData,
        [field]: value,
      });
    },
  },
};
</script>

<style scoped>
.task-creation-form {
  width: 100%;
}

/* Compact Task Card - TickTick/Todoist Style */
.task-card-compact {
  background: #f9f9f9;
  border-radius: 8px;
  padding: 16px;
  margin-bottom: 16px;
  border: 1px solid #e0e0e0;
}

.task-title-input >>> .v-input__control .v-input__slot {
  font-size: 18px !important;
  font-weight: 600 !important;
  padding: 0 0 8px 0 !important;
  box-shadow: none !important;
  background: transparent !important;
  border-bottom: 1px solid #e8e8e8 !important;
}

.task-title-input >>> input {
  font-size: 18px !important;
  font-weight: 600 !important;
  line-height: 1.4 !important;
}

.task-title-input >>> input::placeholder {
  color: #999 !important;
  font-weight: 500 !important;
}

.task-description-editor {
  border-top: 1px solid #e8e8e8;
  /* Lines the description up with the title above it. */
  margin: 0 -10px;
  padding-top: 4px;
}

/* Mobile responsive */
@media (max-width: 600px) {
  .task-card-compact {
    padding: 12px;
  }

  .task-title-input >>> .v-input__control .v-input__slot,
  .task-title-input >>> input {
    font-size: 16px !important;
  }
}
</style>
