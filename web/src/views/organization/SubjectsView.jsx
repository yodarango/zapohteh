/* eslint-disable react/prop-types */
import { useState, useEffect } from "react";
import { Button, Input, TextArea, Loading, ConfirmationModal, Modal } from "@ds";
import { CategoryTree } from "@components/shared";
import {
  API_GET_SUBJECTS,
  API_POST_SUBJECTS,
  API_PUT_SUBJECTS,
  API_DELETE_SUBJECTS,
} from "@constants";
import { useGet, authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import { categoryPath, descendantIds } from "../library/libraryApi";

// A round swatch that triggers the hidden native color picker, mirroring the
// shelf icon color picker, so the color input no longer shows an ugly HTML
// color control.
const ColorInput = ({ value, onChange }) => (
  <label
    title='Color'
    className='relative flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-dr-border'
    style={{ backgroundColor: value || "#000000" }}
  >
    <input
      type='color'
      value={value || "#000000"}
      onChange={(event) => onChange(event.target.value)}
      aria-label='Color'
      className='absolute inset-0 h-full w-full cursor-pointer rounded-full opacity-0'
    />
  </label>
);

export const SubjectsView = () => {
  const { showToast } = useAppContext();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("");
  const [parentId, setParentId] = useState("");
  const [editingSubjectId, setEditingSubjectId] = useState(null);
  const [savingSubject, setSavingSubject] = useState(false);
  const [deletingSubjectId, setDeletingSubjectId] = useState(null);
  const [isDeletingSubject, setIsDeletingSubject] = useState(false);
  const [showInlineForm, setShowInlineForm] = useState(false);
  // { mode: "nested" | "edit", parent?: subject }
  const [modal, setModal] = useState(null);

  const {
    data: subjectsData,
    loading: subjectsLoading,
    error: subjectsError,
    refetch: refetchSubjects,
  } = useGet({ url: API_GET_SUBJECTS });
  const subjects = subjectsData || [];

  useEffect(() => {
    if (subjectsError) {
      showToast({ type: "danger", message: String(subjectsError) });
    }
  }, [subjectsError, showToast]);

  const resetSubjectForm = () => {
    setName("");
    setDescription("");
    setColor("");
    setParentId("");
    setEditingSubjectId(null);
  };

  const openTopForm = () => {
    resetSubjectForm();
    setShowInlineForm((open) => !open);
  };

  const openNestedForm = (subject) => {
    resetSubjectForm();
    setShowInlineForm(false);
    setModal({ mode: "nested", parent: subject });
  };

  const openEditForm = (subject) => {
    setName(subject.name);
    setDescription(subject.description || "");
    setColor(subject.color);
    setParentId(subject.parentId ? String(subject.parentId) : "");
    setEditingSubjectId(subject.id);
    setShowInlineForm(false);
    setModal({ mode: "edit" });
  };

  const closeModal = () => {
    if (savingSubject) return;
    setModal(null);
  };

  const handleSubjectSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !color.trim() || savingSubject) {
      showToast({ type: "danger", message: "Please enter a name and a color" });
      return;
    }

    setSavingSubject(true);
    try {
      const isEditing = editingSubjectId != null;
      const url = isEditing
        ? `${API_PUT_SUBJECTS}/${editingSubjectId}`
        : API_POST_SUBJECTS;
      const submitParentId = isEditing
        ? parentId
          ? Number(parentId)
          : null
        : modal?.mode === "nested"
          ? modal.parent.id
          : null;
      const res = await fetch(url, {
        method: isEditing ? "PUT" : "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          color: color.trim(),
          parentId: submitParentId,
        }),
      });
      const result = await res.json();
      if (result.errors || result.error || !result.success) {
        showToast({
          type: "danger",
          message: String(result.errors || result.error || "Failed to save subject"),
        });
      } else {
        showToast({
          type: "success",
          message: isEditing ? "Subject updated" : "Subject created",
        });
        resetSubjectForm();
        setShowInlineForm(false);
        setModal(null);
        refetchSubjects();
      }
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Something went wrong",
      });
    } finally {
      setSavingSubject(false);
    }
  };

  const handleSubjectDelete = async () => {
    if (!deletingSubjectId) return;
    setIsDeletingSubject(true);
    try {
      const res = await fetch(`${API_DELETE_SUBJECTS}/${deletingSubjectId}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      const result = await res.json();
      if (result.errors || result.error || !result.success) {
        showToast({
          type: "danger",
          message: String(result.errors || result.error || "Failed to delete subject"),
        });
      } else {
        showToast({ type: "success", message: "Subject deleted" });
        if (editingSubjectId === deletingSubjectId) {
          resetSubjectForm();
          setModal(null);
        }
        refetchSubjects();
      }
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Something went wrong",
      });
    } finally {
      setIsDeletingSubject(false);
      setDeletingSubjectId(null);
    }
  };

  const subjectFields = (
    <>
      <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
        <Input
          label='Name'
          placeholder='e.g. History'
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div>
          <label className='mb-1 block text-sm font-medium text-dr-text'>
            Color
          </label>
          <div className='flex items-center gap-3'>
            <ColorInput value={color} onChange={setColor} />
            <Input
              placeholder='#3b82f6 or rgb(59, 130, 246)'
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className='flex-1'
            />
          </div>
        </div>
      </div>
      {modal?.mode === "edit" && (
        <div className='mt-4'>
          <label className='mb-1 block text-sm font-medium text-dr-text' htmlFor='subject-parent'>Parent subject</label>
          <select id='subject-parent' value={parentId} onChange={(event) => setParentId(event.target.value)} className='w-full rounded-xl border border-dr-border bg-dr-surface px-3 py-2 text-sm text-dr-text'>
            <option value=''>None — top-level subject</option>
            {subjects.filter((subject) => editingSubjectId == null || !descendantIds(editingSubjectId, subjects).has(subject.id)).map((subject) => <option key={subject.id} value={subject.id}>{categoryPath(subject, subjects)}</option>)}
          </select>
        </div>
      )}
      <div className='mt-4'>
        <TextArea
          label='Description'
          placeholder='Brief description of the subject'
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
    </>
  );

  return (
    <section className='mx-auto w-full max-w-[800px]'>
      <div className='mb-1 flex items-center gap-2'>
        <h1 className='text-2xl font-bold text-dr-text'>Subjects</h1>
        <button
          type='button'
          onClick={openTopForm}
          aria-label='Add subject'
          title='Add subject'
          className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-accent transition-colors hover:bg-dr-accent-light focus-visible:outline-2 focus-visible:outline-dr-accent'
        >
          <ion-icon name='add-outline' className='text-2xl' aria-hidden='true' />
        </button>
      </div>
      <p className='mb-6 text-sm text-dr-text-muted'>
        Organize your books and lessons into a hierarchy of subjects.
      </p>

      {showInlineForm && (
        <form
          onSubmit={handleSubjectSubmit}
          className='mb-8 rounded-2xl border border-dr-border bg-dr-surface p-4'
        >
          {subjectFields}
          <div className='mt-4 flex items-center justify-end gap-3'>
            <Button
              type='button'
              secondary
              onClick={() => {
                resetSubjectForm();
                setShowInlineForm(false);
              }}
              disabled={savingSubject}
            >
              Cancel
            </Button>
            <Button primary disabled={savingSubject} isLoading={savingSubject}>
              Create subject
            </Button>
          </div>
        </form>
      )}

      <ConfirmationModal
        open={deletingSubjectId != null}
        onClose={() => setDeletingSubjectId(null)}
        onConfirm={handleSubjectDelete}
        title='Delete subject'
        message='Are you sure you want to delete this subject? This action cannot be undone.'
        confirmText='Delete'
        cancelText='Cancel'
        confirmVariant='danger'
        isLoading={isDeletingSubject}
      />

      {subjectsLoading && (
        <div className='flex justify-center py-12'>
          <Loading size={40} />
        </div>
      )}

      {!subjectsLoading && !subjectsError && subjects.length === 0 && (
        <p className='py-12 text-center text-dr-text-muted'>
          No subjects yet. Click the + button to create your first subject.
        </p>
      )}

      {!subjectsLoading && !subjectsError && subjects.length > 0 && (
        <CategoryTree
          categories={subjects}
          onAdd={openNestedForm}
          onEdit={openEditForm}
          onDelete={(subject) => setDeletingSubjectId(subject.id)}
          actionsInMenu
        />
      )}

      <Modal
        open={modal != null}
        onClose={closeModal}
        title={modal?.mode === "edit" ? "Edit subject" : modal?.parent?.name || "New subject"}
      >
        <form onSubmit={handleSubjectSubmit} className='flex flex-col gap-4'>
          {modal?.mode === "nested" && modal.parent?.description && (
            <p className='-mt-1 text-sm text-black/70'>
              {modal.parent.description}
            </p>
          )}
          {subjectFields}
          <div className='flex items-center justify-end gap-3'>
            <Button type='button' secondary onClick={closeModal} disabled={savingSubject}>
              Cancel
            </Button>
            <Button primary disabled={savingSubject} isLoading={savingSubject}>
              {modal?.mode === "edit" ? "Update subject" : "Create subject"}
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
};
