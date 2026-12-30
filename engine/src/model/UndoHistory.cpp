#include "tune/model/UndoHistory.h"

#include <algorithm>
#include <utility>

namespace tune
{
UndoHistory::UndoHistory (Project initial, const std::string& initialLabel)
{
    UndoNode root;
    root.id = 0;
    root.parent = -1;
    root.label = initialLabel;
    root.state = std::move (initial);
    nodes_.push_back (std::move (root));
    currentId_ = 0;
}

int UndoHistory::commit (const std::string& label, Project state)
{
    UndoNode node;
    node.id = static_cast<int> (nodes_.size());
    node.parent = currentId_;
    node.label = label;
    node.state = std::move (state);

    // Guard against re-allocating nodes_ invalidating a reference we hold.
    const int newId = node.id;
    const int parentId = currentId_;
    nodes_.push_back (std::move (node));
    nodes_[(size_t) parentId].children.push_back (newId);
    currentId_ = newId;
    return newId;
}

bool UndoHistory::canUndo() const noexcept
{
    return nodes_[(size_t) currentId_].parent >= 0;
}

bool UndoHistory::canRedo() const noexcept
{
    return ! nodes_[(size_t) currentId_].children.empty();
}

bool UndoHistory::undo()
{
    const int parent = nodes_[(size_t) currentId_].parent;
    if (parent < 0)
    {
        return false;
    }
    currentId_ = parent;
    return true;
}

bool UndoHistory::redo()
{
    const auto& children = nodes_[(size_t) currentId_].children;
    if (children.empty())
    {
        return false;
    }
    // Redo follows the most recently created branch.
    currentId_ = children.back();
    return true;
}

bool UndoHistory::jumpTo (int id)
{
    if (id < 0 || id >= static_cast<int> (nodes_.size()))
    {
        return false;
    }
    currentId_ = id;
    return true;
}

std::vector<std::string> UndoHistory::path() const
{
    std::vector<std::string> labels;
    int id = currentId_;
    while (id >= 0)
    {
        labels.push_back (nodes_[(size_t) id].label);
        id = nodes_[(size_t) id].parent;
    }
    std::reverse (labels.begin(), labels.end());
    return labels;
}
} // namespace tune
